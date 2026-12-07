import { getOrCreateWorkspace } from "@survey-harness/db/workspace";
import type { Auth } from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";
import { Elysia } from "elysia";

export type AppDeps = { db: Database; auth: Auth };

export function createApp({ db, auth }: AppDeps) {
  return new Elysia()
    .all("/api/auth/*", async ({ request, status }) => {
      if (["POST", "GET"].includes(request.method)) {
        return auth.handler(request);
      }
      return status(405);
    })
    .get("/api/me", async ({ request, status }) => {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session) return status(401, { error: "Unauthorized" });
      const { id, name, email, image } = session.user;
      const workspace = await getOrCreateWorkspace(db, id);
      return {
        user: { id, name, email, image: image ?? null },
        workspace: { id: workspace.id, name: workspace.name },
      };
    })
    .get("/", () => "OK");
}

export type App = ReturnType<typeof createApp>;
