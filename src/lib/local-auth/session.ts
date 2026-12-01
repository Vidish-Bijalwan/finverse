/**
 * Local (dev-only) accounts — client-safe helpers.
 *
 * No node imports here: this module is imported by `lib/auth.tsx`,
 * `lib/finance/db.ts` and the login page, so it must bundle for the
 * browser. All server work goes through the `/api/local-auth/*` routes,
 * which dynamically import `local-auth/server.ts`.
 *
 * Gate: local auth is offered only when Supabase is unconfigured (local
 * dev without `.env`) or when `VITE_LOCAL_AUTH_ENABLED=true`. In
 * production with Supabase configured it stays off.
 */

import type { LocalSessionUser } from "./types";

export type { LocalSessionUser } from "./types";

export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_ANON_KEY"]);
}

export function isLocalAuthEnabled(): boolean {
  return (
    import.meta.env["VITE_LOCAL_AUTH_ENABLED"] === "true" ||
    (import.meta.env.DEV && !isSupabaseConfigured())
  );
}

/**
 * Module-level cache of the current local session, populated by
 * `AuthProvider` on boot / login / logout. The data layer (`lib/finance/db.ts`,
 * `lib/watchlist.ts`) reads it synchronously to decide whether reads resolve
 * empty and mutations refuse — the auth context itself can't be used there.
 * `undefined` means "not checked yet"; `null` means "no local session".
 */
let cachedLocalUser: LocalSessionUser | null | undefined = undefined;

export function getLocalSessionUser(): LocalSessionUser | null {
  return cachedLocalUser ?? null;
}

export function setLocalSessionUser(user: LocalSessionUser | null): void {
  cachedLocalUser = user;
}

async function parseResponse(response: Response): Promise<{ user: LocalSessionUser }> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "message" in body
        ? String((body as { message: unknown }).message)
        : "Something went wrong. Please try again.";
    throw new Error(message);
  }
  return body as { user: LocalSessionUser };
}

/** Create a local account and start a session. */
export async function localSignUp(
  name: string,
  email: string,
  password: string,
): Promise<LocalSessionUser> {
  const response = await fetch("/api/local-auth/signup", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
  const { user } = await parseResponse(response);
  setLocalSessionUser(user);
  return user;
}

/** Sign in to a local account and start a session. */
export async function localSignIn(email: string, password: string): Promise<LocalSessionUser> {
  const response = await fetch("/api/local-auth/login", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const { user } = await parseResponse(response);
  setLocalSessionUser(user);
  return user;
}

/** End the local session. */
export async function localSignOut(): Promise<void> {
  try {
    await fetch("/api/local-auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
  } finally {
    setLocalSessionUser(null);
  }
}

/** Read the current local session from the server (cookie). */
export async function fetchLocalSession(): Promise<LocalSessionUser | null> {
  const response = await fetch("/api/local-auth/session", {
    method: "GET",
    credentials: "same-origin",
  });
  if (!response.ok) {
    setLocalSessionUser(null);
    return null;
  }
  const body: unknown = await response.json().catch(() => null);
  const user =
    typeof body === "object" && body !== null && "user" in body
      ? (body as { user: LocalSessionUser | null }).user
      : null;
  setLocalSessionUser(user);
  return user;
}
