import type { Database } from "@coforms/db";
import { Elysia, t } from "elysia";

import { resumeMemberPartial } from "../domain/partials";
import {
  claimResponse,
  getMemberFile,
  getMemberResponse,
  listMemberPartials,
  listMemberResponses,
} from "../domain/members";
import type { SessionUserOf } from "../session";
import type { Storage } from "../storage";

export type MeRouteDeps = { db: Database; storage: Storage; sessionUser: SessionUserOf };

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function intParam(raw: string | undefined, fallback: number, min: number, max: number) {
  const n = Number(raw);
  return raw !== undefined && Number.isInteger(n) ? Math.min(Math.max(n, min), max) : fallback;
}

/** The Member API: every route is scoped by the session's user and sees only what that user linked. */
export const meRoutes = ({ db, storage, sessionUser }: MeRouteDeps) =>
  new Elysia()
    .get("/api/me/responses", async ({ request, query, status }) => {
      const user = await sessionUser(request);
      if (!user) return status(401, { error: "Unauthorized" });
      return listMemberResponses(db, user.id, {
        offset: intParam(query.offset, 0, 0, Number.MAX_SAFE_INTEGER),
        limit: intParam(query.limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
      });
    })
    .post(
      "/api/me/responses/claim",
      async ({ request, body, status }) => {
        const user = await sessionUser(request);
        if (!user) return status(401, { error: "Unauthorized" });
        const claimed = await claimResponse(db, user.id, body.token);
        return claimed ?? status(404, { error: "This copy cannot be kept" });
      },
      { body: t.Object({ token: t.String({ minLength: 1, maxLength: 200 }) }) },
    )
    .get("/api/me/responses/:id", async ({ request, params, status }) => {
      const user = await sessionUser(request);
      if (!user) return status(401, { error: "Unauthorized" });
      return (
        (await getMemberResponse(db, user.id, params.id)) ??
        status(404, { error: "Response not found" })
      );
    })
    .get("/api/me/partials", async ({ request, status }) => {
      const user = await sessionUser(request);
      if (!user) return status(401, { error: "Unauthorized" });
      return listMemberPartials(db, user.id);
    })
    // Resumes the Member's unsent Form on this device; the answer to "continue" (404 when none).
    .post(
      "/api/me/forms/:slug/resume",
      async ({ request, params, body, status }) => {
        const user = await sessionUser(request);
        if (!user) return status(401, { error: "Unauthorized" });
        const resumed = await resumeMemberPartial(db, params.slug, {
          userId: user.id,
          token: body?.token,
        });
        return resumed ?? status(404, { error: "Nothing to resume" });
      },
      { body: t.Optional(t.Object({ token: t.Optional(t.String()) })) },
    )
    .get("/api/me/files/:fileId", async ({ request, params, status }) => {
      const user = await sessionUser(request);
      if (!user) return status(401, { error: "Unauthorized" });
      const file = await getMemberFile(db, user.id, params.fileId);
      if (!file) return status(404, { error: "File not found" });
      return new Response(null, {
        status: 302,
        headers: {
          location: storage.presignGet(file.storageKey, undefined, { filename: file.filename }),
        },
      });
    });
