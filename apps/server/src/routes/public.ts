import type { Database } from "@survey-harness/db";
import { Elysia, t } from "elysia";

import { createPartial, getPartial, savePartial, submitPartial } from "../domain/partials";
import { getPublicForm } from "../domain/responses";
import { completeUpload, deleteUpload, requestUpload } from "../domain/uploads";
import type { Storage } from "../storage";

export type PublicRouteDeps = { db: Database; storage: Storage };

const answersBody = t.Object({ answers: t.Record(t.String(), t.Unknown()) });

export const publicRoutes = ({ db, storage }: PublicRouteDeps) =>
  new Elysia()
    .get("/api/public/forms/:slug", async ({ params, status }) => {
      const form = await getPublicForm(db, params.slug);
      if (!form) return status(404, { error: "Form not found" });
      return form;
    })
    .post("/api/public/forms/:slug/partials", async ({ params, status }) => {
      const created = await createPartial(db, params.slug);
      if (!created) return status(404, { error: "Form not found" });
      return created;
    })
    .get("/api/public/partials/:token", async ({ params, status }) => {
      const result = await getPartial(db, params.token);
      if (result.ok) return result.view;
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Saved answers not found" });
    })
    .put(
      "/api/public/partials/:token",
      async ({ params, body, status }) => {
        const result = await savePartial(db, params.token, body.answers);
        if (result.ok) return { ok: true };
        return result.kind === "expired"
          ? status(410, { error: "These saved answers have expired" })
          : status(404, { error: "Saved answers not found" });
      },
      { body: answersBody },
    )
    .post("/api/public/partials/:token/submit", async ({ params, status }) => {
      const result = await submitPartial(db, storage, params.token);
      if (result.ok) return status(201, { responseId: result.responseId });
      if (result.kind === "invalid") return status(422, { errors: result.errors });
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Saved answers not found" });
    })
    .post(
      "/api/public/partials/:token/uploads",
      async ({ params, body, status }) => {
        const result = await requestUpload(db, storage, params.token, body);
        if (result.ok) return { fileId: result.fileId, uploadUrl: result.uploadUrl };
        if (result.kind === "invalid") return status(422, { error: result.message });
        return result.kind === "expired"
          ? status(410, { error: "These saved answers have expired" })
          : status(404, { error: "Saved answers not found" });
      },
      {
        body: t.Object({
          questionId: t.String(),
          filename: t.String({ minLength: 1, maxLength: 255 }),
          contentType: t.String({ minLength: 1, maxLength: 255 }),
          size: t.Integer(),
        }),
      },
    )
    .post("/api/public/partials/:token/uploads/:fileId/complete", async ({ params, status }) => {
      const result = await completeUpload(db, storage, params.token, params.fileId);
      if (result.ok) return { fileId: result.fileId, filename: result.filename, size: result.size };
      if (result.kind === "invalid") return status(422, { error: result.message });
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Upload not found" });
    })
    .delete("/api/public/partials/:token/uploads/:fileId", async ({ params, status }) => {
      const result = await deleteUpload(db, storage, params.token, params.fileId);
      if (result.ok) return { ok: true };
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Upload not found" });
    });
