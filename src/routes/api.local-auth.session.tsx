import { createFileRoute } from "@tanstack/react-router";

/**
 * Local (dev-only) session check — GET /api/local-auth/session.
 * Reads the `finverse-local` cookie and returns the signed-in local user,
 * or `{ user: null }` when there is no valid local session. Always 200:
 * "no session" is a normal state, not an error.
 */
export const Route = createFileRoute("/api/local-auth/session")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const server = await import("@/lib/local-auth/server");
        if (!server.isLocalAuthEnabledServer()) {
          return Response.json({ user: null });
        }
        const user = await server.getLocalSessionFromCookie(request.headers.get("cookie"));
        return Response.json({ user });
      },
    },
  },
});
