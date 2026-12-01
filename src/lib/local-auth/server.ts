/**
 * Local (dev-only) accounts — server-only module.
 *
 * On-the-spot email + password accounts stored in `data/local-users.json`
 * (gitignored, created on first signup), for use while Supabase / Google
 * sign-in isn't set up yet. Temporary: remove before shipping (see
 * `src/lib/local-auth/README.md`).
 *
 * Import ONLY from API routes (`src/routes/api.local-auth.*`) via dynamic
 * import — this module uses node:fs / node:crypto and must never land in
 * the client bundle. The pattern matches the Razorpay webhook
 * (`src/routes/api.razorpay-webhook.tsx`).
 *
 * Security shape (same as the guest-demo framing):
 * - Passwords are scrypt-hashed with a per-user random salt. The JSON store
 *   never holds a plaintext password.
 * - Sessions are HMAC-signed tokens in an HttpOnly cookie (`finverse-local`,
 *   7 days). The secret is `LOCAL_AUTH_SECRET` when set; otherwise a fixed
 *   dev-only placeholder — local auth is off in production unless explicitly
 *   enabled, so the placeholder only ever guards throwaway dev accounts.
 * - Login failures return a generic "Invalid email or password." so an
 *   attacker can't probe which emails exist.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { dirname, join } from "node:path";

import { validatePassword } from "../auth/password-policy";
import type { LocalSessionUser, LocalUser } from "./types";

export type { LocalSessionUser, LocalUser } from "./types";

export const LOCAL_SESSION_COOKIE = "finverse-local";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NAME_LENGTH = 80;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function storePath(): string {
  return process.env["LOCAL_USERS_FILE"] ?? join(process.cwd(), "data", "local-users.json");
}

function signingSecret(): string {
  return process.env["LOCAL_AUTH_SECRET"] ?? "finverse-local-dev-only-secret";
}

/**
 * Whether local auth is available on this server.
 * On in local dev; off in production unless `LOCAL_AUTH_ENABLED=true`.
 * The client offers the local forms only when Supabase is unconfigured
 * (or `VITE_LOCAL_AUTH_ENABLED=true`) — see `local-auth/session.ts`.
 */
export function isLocalAuthEnabledServer(): boolean {
  return process.env["LOCAL_AUTH_ENABLED"] === "true" || process.env["NODE_ENV"] !== "production";
}

interface Store {
  users: LocalUser[];
}

async function readStore(): Promise<Store> {
  try {
    const raw = await readFile(storePath(), "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && Array.isArray((parsed as Store).users)) {
      return parsed as Store;
    }
    return { users: [] };
  } catch {
    // Missing or corrupt store — start empty (a corrupt file is
    // overwritten on the next successful signup, same as first run).
    return { users: [] };
  }
}

async function writeStore(store: Store): Promise<void> {
  const path = storePath();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(store, null, 2)}\n`, "utf-8");
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expected] = parts as [string, string, string];
  const actual = scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expected, "hex");
  if (actual.length !== expectedBuf.length) return false;
  return timingSafeEqual(actual, expectedBuf);
}

export interface ValidatedLocalAccount {
  name: string;
  email: string;
  password: string;
}

/**
 * Validate raw signup/login input. `requireName` is true for signup, false
 * for login. Returns the cleaned values or an error message.
 */
export function validateLocalAccountInput(
  input: { name?: unknown; email?: unknown; password?: unknown },
  requireName: boolean,
): { value: ValidatedLocalAccount } | { error: string } {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (requireName && (name.length === 0 || name.length > MAX_NAME_LENGTH)) {
    return { error: "Enter your name." };
  }
  if (!EMAIL_RE.test(email)) {
    return { error: "Enter a valid email address." };
  }
  const policyError = validatePassword(password);
  if (policyError) return { error: policyError };
  return { value: { name, email, password } };
}

export function toSessionUser(user: LocalUser): LocalSessionUser {
  return { id: user.id, name: user.name, email: user.email };
}

export async function createLocalUser(
  input: ValidatedLocalAccount,
): Promise<{ user: LocalUser } | { error: string; status: number }> {
  const store = await readStore();
  if (store.users.some((u) => u.email.toLowerCase() === input.email.toLowerCase())) {
    return {
      error: "An account with this email already exists. Try logging in.",
      status: 409,
    };
  }
  const user: LocalUser = {
    id: randomBytes(16).toString("hex"),
    name: input.name,
    email: input.email,
    passwordHash: hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  await writeStore(store);
  return { user };
}

export async function verifyLocalUser(email: string, password: string): Promise<LocalUser | null> {
  const store = await readStore();
  const user = store.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (!user) return null;
  if (!verifyPassword(password, user.passwordHash)) return null;
  return user;
}

/** HMAC-signed session token: `<userId>.<expiresAtMs>.<signature-hex>`. */
export function signLocalSession(user: LocalSessionUser): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = `${user.id}.${expiresAt}`;
  const signature = createHmac("sha256", signingSecret()).update(payload).digest("hex");
  return `${payload}.${signature}`;
}

export async function verifyLocalSession(
  token: string | null | undefined,
): Promise<LocalSessionUser | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, expiresAtRaw, signature] = parts as [string, string, string];
  const expiresAt = Number(expiresAtRaw);
  if (!userId || !Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  const payload = `${userId}.${expiresAt}`;
  const expected = createHmac("sha256", signingSecret()).update(payload).digest("hex");
  const sigBuf = Buffer.from(signature, "hex");
  const expBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  const store = await readStore();
  const user = store.users.find((u) => u.id === userId);
  return user ? toSessionUser(user) : null;
}

/** Read the local session from a Cookie header value. */
export async function getLocalSessionFromCookie(
  cookieHeader: string | null,
): Promise<LocalSessionUser | null> {
  if (!cookieHeader) return null;
  const match = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${LOCAL_SESSION_COOKIE}=`));
  if (!match) return null;
  const token = decodeURIComponent(match.slice(LOCAL_SESSION_COOKIE.length + 1));
  return verifyLocalSession(token);
}

export function localSessionCookie(token: string): string {
  const secure = process.env["NODE_ENV"] === "production" ? "; Secure" : "";
  return (
    `${LOCAL_SESSION_COOKIE}=${encodeURIComponent(token)}; ` +
    `HttpOnly; Path=/; Max-Age=${SESSION_TTL_MS / 1000}; SameSite=Lax${secure}`
  );
}

export function clearLocalSessionCookie(): string {
  return `${LOCAL_SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`;
}
