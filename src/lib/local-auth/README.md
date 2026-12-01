# Local accounts (temporary, dev-only)

On-the-spot email + password accounts for use while Supabase / Google
sign-in isn't set up yet. **Remove before shipping** — this is a local
development stand-in, not a production auth system.

## How it works

- Sign-up / login happen on the login page (`/login`) when local auth is
  on. Accounts are stored in `data/local-users.json` (gitignored, created
  on first signup). Passwords are scrypt-hashed with a per-user salt;
  the store never holds a plaintext password.
- Sessions are HMAC-signed tokens in an HttpOnly cookie (`finverse-local`,
  7 days). The signing secret is `LOCAL_AUTH_SECRET` when set, otherwise
  a fixed dev-only placeholder.
- A local account has no Supabase identity, so it can't touch Supabase
  data: every finance / watchlist **read resolves empty** (a fresh
  account's empty state) and every **write refuses** with
  "Local accounts are read-only — nothing is saved." AI / RAG features
  need Supabase and fail honestly for local users.
- The dashboard greets the local user by their own name; onboarding is
  skipped (it writes to Supabase).

## When it's on

- **Client** (`local-auth/session.ts`): on when
  `VITE_LOCAL_AUTH_ENABLED=true`, or automatically in local dev while
  Supabase is unconfigured (no `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`).
  Off in production with Supabase configured.
- **Server** (`local-auth/server.ts`): on when `LOCAL_AUTH_ENABLED=true`,
  or whenever `NODE_ENV !== "production"`. Production refuses local
  auth unless explicitly enabled.

## Files

| File                                    | What it is                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/local-auth/server.ts`          | Server-only: JSON store, scrypt, HMAC session, cookie helpers. Never imported by client code — API routes dynamic-import it. |
| `src/lib/local-auth/session.ts`         | Client-safe: gate, session cache, `fetch` wrappers for the API routes.                                                       |
| `src/lib/local-auth/types.ts`           | Shared types (no node imports).                                                                                              |
| `src/routes/api.local-auth.signup.tsx`  | POST `/api/local-auth/signup`                                                                                                |
| `src/routes/api.local-auth.login.tsx`   | POST `/api/local-auth/login`                                                                                                 |
| `src/routes/api.local-auth.logout.tsx`  | POST `/api/local-auth/logout`                                                                                                |
| `src/routes/api.local-auth.session.tsx` | GET `/api/local-auth/session`                                                                                                |
| `src/lib/local-auth/local-auth.test.ts` | Unit tests (store, validation, session tokens, gate).                                                                        |

Touched app code: `src/lib/auth.tsx` (local session check on boot,
`signIn` / `signUp` / `signOut` branch to local), `src/routes/login.tsx`
(name field on signup, local note, Google button hidden with a note when
Supabase is unconfigured), `src/lib/finance/db.ts` (`uid()` refuses for
local users, `readUid()` + empty reads), `src/lib/watchlist.ts` (same
split).

## Removal

Delete `src/lib/local-auth/` and `src/routes/api.local-auth.*`, revert
the `auth.tsx` / `login.tsx` / `db.ts` / `watchlist.ts` hunks, drop the
`.gitignore` line, and delete `data/local-users.json`.
