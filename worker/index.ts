import { createAuth } from "./auth";
import { handleApi } from "./api";

function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return Response.json({ status: "ok", app: "life-tracker" });
    }

    const auth = createAuth(env, request);
    if (url.pathname.startsWith("/api/auth/")) return auth.handler(request);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });

    try {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return jsonError("Accedi per continuare.", 401);
      return await handleApi(request, env, session.user.id);
    } catch (error) {
      console.error(JSON.stringify({
        message: "API request failed",
        path: url.pathname,
        error: error instanceof Error ? error.message : "unknown",
      }));
      return jsonError("Si è verificato un errore. Riprova.", 500);
    }
  },
} satisfies ExportedHandler<Env>;
