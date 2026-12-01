import { createFileRoute } from "@tanstack/react-router";

/**
 * Local (dev-only) signup — POST /api/local-auth/signup.
 *
 * Raw request handler (NOT a createServerFn): the handler sets the
 * HttpOnly session cookie, and the app's server-function context doesn't
 * expose response-cookie plumbing the way a route handler does. The
 * handler logic lives in `src/lib/local-auth/server.ts`, dynamically
 * imported so node:crypto / node:fs never lands in the client bundle.
 * Same rationale as the Razorpay webhook (`api.razorpay-webhook.tsx`).
 */
export const Route = createFileRoute("/api/local-auth/signup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const server = await import("@/lib/local-auth/server");
        if (!server.isLocalAuthEnabledServer()) {
          return Response.json({ message: "Local sign-in is not enabled." }, { status: 403 });
        }
        let body: unknown = null;
        try {
          body = await request.json();
        } catch {
          body = null;
        }
        const validated = server.validateLocalAccountInput(
          (body ?? {}) as { name?: unknown; email?: unknown; password?: unknown },
          true,
        );
        if ("error" in validated) {
          return Response.json({ message: validated.error }, { status: 400 });
        }
        const created = await server.createLocalUser(validated.value);
        if ("error" in created) {
          return Response.json({ message: created.error }, { status: created.status });
        }
        const user = server.toSessionUser(created.user);
        return Response.json(
          { user },
          {
            status: 201,
            headers: { "Set-Cookie": server.localSessionCookie(server.signLocalSession(user)) },
          },
        );
      },
    },
  },
});
