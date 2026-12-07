import type { Auth } from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";
import { Elysia } from "elysia";

import { cancelPublish, confirmPublish, getPublication } from "../domain/publish";
import type { SessionWorkspace } from "../session";
import type { Storage } from "../storage";

export type RouteDeps = {
  db: Database;
  auth: Auth;
  baseUrl: string;
  storage: Storage;
  sessionWorkspace: SessionWorkspace;
};

export const publishRoutes = ({ db, storage, baseUrl, sessionWorkspace }: RouteDeps) =>
  new Elysia()
    .get("/api/forms/:id/publication", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const publication = await getPublication(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
        baseUrl,
      });
      if (!publication) return status(404, { error: "Form not found" });
      return publication;
    })
    .post("/api/forms/:id/publish", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const result = await confirmPublish(db, storage, {
        workspaceId: current.workspace.id,
        formId: params.id,
      });
      if (result.ok) return { version: result.version };
      if (result.kind === "not_found") return status(404, { error: "Form not found" });
      return status(409, { error: "Not publishable", blockers: result.blockers });
    })
    .post("/api/forms/:id/publish/cancel", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return status(401, { error: "Unauthorized" });
      const result = await cancelPublish(db, {
        workspaceId: current.workspace.id,
        formId: params.id,
      });
      if (!result.ok) return status(404, { error: "Form not found" });
      return { ok: true };
    });
