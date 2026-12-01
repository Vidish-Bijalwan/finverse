/**
 * Shared types for local (dev-only) accounts.
 *
 * Pure types only — no node imports, so both the server module
 * (`local-auth/server.ts`) and client code (`local-auth/session.ts`,
 * `lib/auth.tsx`) can import this file safely.
 */

/** A local account as stored in `data/local-users.json`. */
export interface LocalUser {
  id: string;
  name: string;
  email: string;
  /** scrypt hash: `scrypt:<salt-hex>:<hash-hex>`. Never sent to the client. */
  passwordHash: string;
  createdAt: string;
}

/** The public shape of a signed-in local user (no password hash). */
export interface LocalSessionUser {
  id: string;
  name: string;
  email: string;
}
