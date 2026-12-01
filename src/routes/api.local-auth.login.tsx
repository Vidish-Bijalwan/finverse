import { createFileRoute } from "@tanstack/react-router";

/**
 * Local (dev-only) login — POST /api/local-auth/login.
 * See `api.local-auth.signup.tsx` for why this is a raw route handler.
 * Failures return a generic message so an attacker can't probe which
 * emails have accounts.
 */
export const Route = createFileRoute("/api/local-auth/login")({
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
          false,
        );
        if ("error" in validated) {
          return Response.json({ message: "Invalid email or password." }, { status: 401 });
        }
        const user = await server.verifyLocalUser(validated.value.email, validated.value.password);
        if (!user) {
          return Response.json({ message: "Invalid email or password." }, { status: 401 });
        }
        const sessionUser = server.toSessionUser(user);
        return Response.json(
          { user: sessionUser },
          {
            headers: {
              "Set-Cookie": server.localSessionCookie(server.signLocalSession(sessionUser)),
            },
          },
        );
      },
    },
  },
});
