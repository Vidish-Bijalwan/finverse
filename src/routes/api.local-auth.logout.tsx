import { createFileRoute } from "@tanstack/react-router";

/**
 * Local (dev-only) logout — POST /api/local-auth/logout.
 * Clears the `finverse-local` session cookie.
 */
export const Route = createFileRoute("/api/local-auth/logout")({
  server: {
    handlers: {
      POST: async () => {
        const server = await import("@/lib/local-auth/server");
        return Response.json(
          { ok: true },
          { headers: { "Set-Cookie": server.clearLocalSessionCookie() } },
        );
      },
    },
  },
});
