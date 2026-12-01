/**
 * Unit tests for local (dev-only) accounts — server module.
 *
 * Runs in node (the repo default). Every test uses its own temp store file
 * via LOCAL_USERS_FILE so nothing touches the real `data/local-users.json`.
 */
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearLocalSessionCookie,
  createLocalUser,
  getLocalSessionFromCookie,
  isLocalAuthEnabledServer,
  localSessionCookie,
  signLocalSession,
  validateLocalAccountInput,
  verifyLocalSession,
  verifyLocalUser,
} from "./server";

let storeDir = "";

beforeEach(async () => {
  storeDir = await mkdtemp(join(tmpdir(), "finverse-local-auth-"));
  vi.stubEnv("LOCAL_USERS_FILE", join(storeDir, "local-users.json"));
  vi.stubEnv("LOCAL_AUTH_SECRET", "test-secret");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(storeDir, { recursive: true, force: true });
});

const VALID = {
  name: "Vidish Test",
  email: "vidish@example.com",
  password: "correct-horse-battery",
};

describe("validateLocalAccountInput", () => {
  it("accepts a valid signup", () => {
    const result = validateLocalAccountInput(VALID, true);
    expect(result).toEqual({
      value: {
        name: "Vidish Test",
        email: "vidish@example.com",
        password: "correct-horse-battery",
      },
    });
  });

  it("accepts login input without a name", () => {
    const result = validateLocalAccountInput(
      { email: "vidish@example.com", password: "correct-horse-battery" },
      false,
    );
    expect("value" in result && result.value.name).toBe("");
  });

  it("rejects a missing name on signup", () => {
    const result = validateLocalAccountInput(
      { email: "a@b.co", password: "correct-horse-battery" },
      true,
    );
    expect(result).toEqual({ error: "Enter your name." });
  });

  it("rejects a bad email", () => {
    const result = validateLocalAccountInput({ ...VALID, email: "not-an-email" }, true);
    expect(result).toEqual({ error: "Enter a valid email address." });
  });

  it("rejects a short password", () => {
    const result = validateLocalAccountInput({ ...VALID, password: "short" }, true);
    expect(result).toEqual({ error: "Password must be at least 8 characters." });
  });

  it("rejects a blocked password", () => {
    const result = validateLocalAccountInput({ ...VALID, password: "password123" }, true);
    expect(result).toEqual({
      error: "This password is too common — choose something harder to guess.",
    });
  });
});

describe("createLocalUser / verifyLocalUser", () => {
  it("creates a user with a salted hash, never the plaintext password", async () => {
    const validated = validateLocalAccountInput(VALID, true);
    expect("value" in validated).toBe(true);
    if (!("value" in validated)) return;
    const created = await createLocalUser(validated.value);
    expect("user" in created).toBe(true);
    if (!("user" in created)) return;
    expect(created.user.passwordHash).toMatch(/^scrypt:[0-9a-f]+:[0-9a-f]+$/);
    expect(created.user.passwordHash).not.toContain("correct-horse-battery");
    expect(created.user.email).toBe("vidish@example.com");
  });

  it("refuses a duplicate email (case-insensitive) with 409", async () => {
    const validated = validateLocalAccountInput(VALID, true);
    if (!("value" in validated)) throw new Error("setup failed");
    await createLocalUser(validated.value);
    const again = await createLocalUser({ ...validated.value, email: "VIDISH@example.com" });
    expect(again).toEqual({
      error: "An account with this email already exists. Try logging in.",
      status: 409,
    });
  });

  it("verifies the right password and rejects the wrong one", async () => {
    const validated = validateLocalAccountInput(VALID, true);
    if (!("value" in validated)) throw new Error("setup failed");
    await createLocalUser(validated.value);
    expect(await verifyLocalUser("vidish@example.com", "correct-horse-battery")).not.toBeNull();
    expect(await verifyLocalUser("vidish@example.com", "wrong-password")).toBeNull();
    expect(await verifyLocalUser("nobody@example.com", "correct-horse-battery")).toBeNull();
  });
});

describe("session tokens", () => {
  async function signedUpUser() {
    const validated = validateLocalAccountInput(VALID, true);
    if (!("value" in validated)) throw new Error("setup failed");
    const created = await createLocalUser(validated.value);
    if (!("user" in created)) throw new Error("setup failed");
    return created.user;
  }

  it("signs and verifies a session round-trip", async () => {
    const user = await signedUpUser();
    const token = signLocalSession({ id: user.id, name: user.name, email: user.email });
    const verified = await verifyLocalSession(token);
    expect(verified).toEqual({ id: user.id, name: "Vidish Test", email: "vidish@example.com" });
  });

  it("rejects a tampered token", async () => {
    const user = await signedUpUser();
    const token = signLocalSession({ id: user.id, name: user.name, email: user.email });
    const tampered = `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`;
    expect(await verifyLocalSession(tampered)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const user = await signedUpUser();
    const payload = `${user.id}.${Date.now() - 1000}`;
    const signature = createHmac("sha256", "test-secret").update(payload).digest("hex");
    expect(await verifyLocalSession(`${payload}.${signature}`)).toBeNull();
  });

  it("rejects a token for a deleted user", async () => {
    const user = await signedUpUser();
    const token = signLocalSession({ id: user.id, name: user.name, email: user.email });
    await rm(join(storeDir, "local-users.json"), { force: true });
    expect(await verifyLocalSession(token)).toBeNull();
  });

  it("reads the session back from a Cookie header", async () => {
    const user = await signedUpUser();
    const sessionUser = { id: user.id, name: user.name, email: user.email };
    const cookie = localSessionCookie(signLocalSession(sessionUser));
    const header = `other=1; ${cookie.split(";")[0] as string}`;
    expect(await getLocalSessionFromCookie(header)).toEqual(sessionUser);
    expect(await getLocalSessionFromCookie("other=1")).toBeNull();
  });

  it("clears the cookie on logout", () => {
    expect(clearLocalSessionCookie()).toContain("Max-Age=0");
  });
});

describe("isLocalAuthEnabledServer", () => {
  it("is on in dev, off in production unless explicitly enabled", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_AUTH_ENABLED", "");
    expect(isLocalAuthEnabledServer()).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    expect(isLocalAuthEnabledServer()).toBe(false);

    vi.stubEnv("LOCAL_AUTH_ENABLED", "true");
    expect(isLocalAuthEnabledServer()).toBe(true);
  });
});
