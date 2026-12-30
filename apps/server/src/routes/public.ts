import type { Database } from "@coforms/db";
import { Elysia, t } from "elysia";

import {
  createPartial,
  discardPartial,
  forkPartial,
  getPartial,
  savePartial,
  submitPartial,
} from "../domain/partials";
import { getPublicForm } from "../domain/responses";
import { completeUpload, deleteUpload, requestUpload } from "../domain/uploads";
import type { SessionUserOf } from "../session";
import type { Storage } from "../storage";

export type PublicRouteDeps = { db: Database; storage: Storage; sessionUser: SessionUserOf };

const TOO_LARGE = { error: "Answers are too large" };
const answersBody = t.Object({
  answers: t.Record(t.String(), t.Unknown()),
  sectionId: t.Optional(t.String()),
});

export const publicRoutes = ({ db, storage, sessionUser }: PublicRouteDeps) =>
  new Elysia()
    .get("/api/public/forms/:slug", async ({ params, status }) => {
      const form = await getPublicForm(db, params.slug);
      if (!form) return status(404, { error: "Form not found" });
      return form;
    })
    // A signed-in Member's Partial response is linked to them and resumed on any device.
    .post(
      "/api/public/forms/:slug/partials",
      async ({ request, params, body, status }) => {
        const user = await sessionUser(request);
        const created = await createPartial(
          db,
          params.slug,
          user ? { userId: user.id, token: body?.token } : undefined,
        );
        if (!created) return status(404, { error: "Form not found" });
        return created;
      },
      { body: t.Optional(t.Object({ token: t.Optional(t.String()) })) },
    )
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
        const result = await savePartial(db, params.token, body.answers, body.sectionId);
        if (result.ok) return { ok: true };
        if (result.kind === "too_large") return status(413, TOO_LARGE);
        if (result.kind === "bad_section") return status(400, { error: "Unknown sectionId" });
        return result.kind === "expired"
          ? status(410, { error: "These saved answers have expired" })
          : status(404, { error: "Saved answers not found" });
      },
      { body: answersBody },
    )
    .delete("/api/public/partials/:token", async ({ params, status }) => {
      const result = await discardPartial(db, params.token);
      if (result.ok) return status(204);
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Saved answers not found" });
    })
    .post("/api/public/partials/:token/fork", async ({ request, params, status }) => {
      const user = await sessionUser(request);
      const result = await forkPartial(db, params.token, user?.id);
      if (result.ok) return { token: result.token };
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Saved answers not found" });
    })
    .post("/api/public/partials/:token/submit", async ({ request, params, status }) => {
      const user = await sessionUser(request);
      const result = await submitPartial(db, params.token, user?.id);
      if (result.ok) {
        return status(201, {
          responseId: result.responseId,
          claimToken: result.claimToken,
          claimExpiresAt: result.claimExpiresAt,
        });
      }
      if (result.kind === "invalid") return status(422, { errors: result.errors });
      if (result.kind === "too_large") return status(413, TOO_LARGE);
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Saved answers not found" });
    })
    .post(
      "/api/public/partials/:token/uploads",
      async ({ params, body, status }) => {
        const result = await requestUpload(db, storage, params.token, body);
        if (result.ok) {
          return {
            fileId: result.fileId,
            uploadUrl: result.uploadUrl,
            contentType: result.contentType,
          };
        }
        if (result.kind === "invalid") {
          return status(422, { error: result.message, code: result.code });
        }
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
      if (result.kind === "invalid") {
        return status(422, { error: result.message, code: result.code });
      }
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Upload not found" });
    })
    .delete("/api/public/partials/:token/uploads/:fileId", async ({ params, status }) => {
      const result = await deleteUpload(db, params.token, params.fileId);
      if (result.ok) return { ok: true };
      return result.kind === "expired"
        ? status(410, { error: "These saved answers have expired" })
        : status(404, { error: "Upload not found" });
    });
