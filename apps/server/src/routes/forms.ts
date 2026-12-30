import type { Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";
import { Elysia, t } from "elysia";

import { createComment, listComments, resolveComment } from "../domain/comments";
import { applyTextEdits } from "../domain/text-edit";
import { isPlainObject } from "../clean-text";
import { getForm, listForms } from "../domain/forms";
import { toActivity } from "../domain/activity";
import {
  getRevision,
  listHistory,
  listRevisions,
  MAX_REVISION_NUMBER,
  revertToRevision,
} from "../domain/revisions";
import { getDraftStatus } from "../domain/status";
import { subscribe, subscribeWorkspace } from "../events";
import type { SessionWorkspace } from "../session";

export type FormRouteDeps = {
  db: Database;
  auth: Auth;
  baseUrl: string;
  sessionWorkspace: SessionWorkspace;
};

const HEARTBEAT_MS = 15_000;

const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });
const notFound = (what = "Form") =>
  Response.json(
    { error: `${what} not found`, code: `${what.toLowerCase()}_not_found` },
    { status: 404 },
  );
const revisionParams = t.Object({
  id: t.String(),
  n: t.Numeric({ minimum: 1, maximum: MAX_REVISION_NUMBER, multipleOf: 1 }),
});

/** Server-sent events: every event as a `data:` line, a comment line as heartbeat. */
function eventStream<E extends { type: string }>(
  subscribeTo: (fn: (event: E) => void) => () => void,
  signal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const unsubscribe = subscribeTo((event) =>
        write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`),
      );
      const heartbeat = setInterval(() => write(": heartbeat\n\n"), HEARTBEAT_MS);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        signal.removeEventListener("abort", onAbort);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      const onAbort = () => cleanup();
      if (signal.aborted) return cleanup();
      signal.addEventListener("abort", onAbort);
      // Flushes headers and tells EventSource how long to wait before reconnecting.
      write("retry: 2000\n\n: connected\n\n");
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export function formRoutes({ db, sessionWorkspace }: FormRouteDeps) {
  /** Resolves the caller's workspace and checks the Form belongs to it. */
  const scoped = async (request: Request, formId: string) => {
    const current = await sessionWorkspace(request);
    if (!current) return { error: unauthorized() } as const;
    const owned = await db.form.findFirst({
      where: { id: formId, workspaceId: current.workspace.id },
      select: { id: true },
    });
    if (!owned) return { error: notFound() } as const;
    return { current, workspaceId: current.workspace.id } as const;
  };

  return new Elysia()
    .get("/api/forms", async ({ request }) => {
      const current = await sessionWorkspace(request);
      if (!current) return unauthorized();
      return { forms: await listForms(db, current.workspace.id) };
    })
    .get("/api/events", async ({ request }) => {
      const current = await sessionWorkspace(request);
      if (!current) return unauthorized();
      return eventStream((fn) => subscribeWorkspace(current.workspace.id, fn), request.signal);
    })
    .get("/api/forms/:id", async ({ request, params }) => {
      const current = await sessionWorkspace(request);
      if (!current) return unauthorized();
      const form = await getForm(db, current.workspace.id, params.id);
      if (!form) return notFound();
      return {
        id: form.id,
        slug: form.slug,
        title: form.title,
        document: form.document,
        updatedAt: form.updatedAt,
      };
    })
    .get("/api/forms/:id/events", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      return eventStream((fn) => subscribe(params.id, fn), request.signal);
    })
    .get("/api/forms/:id/status", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      const status = await getDraftStatus(db, params.id);
      if (!status) return notFound();
      return {
        publishable: status.publishable,
        blockers: status.blockers,
        issues: status.issues,
        tests: {
          results: status.tests.results.map((r) => ({
            id: status.testCaseIds[r.name],
            name: r.name,
            passed: r.passed,
            diff: r.diff,
          })),
          uncoveredConditions: status.tests.uncoveredConditions,
        },
      };
    })
    .get(
      "/api/forms/:id/activity",
      async ({ request, params, query }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const entries = await db.activityEntry.findMany({
          where: { formId: params.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: query.limit,
        });
        return { entries: entries.map(toActivity) };
      },
      {
        query: t.Object({
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 200, default: 50 })),
        }),
      },
    )
    .get("/api/forms/:id/comments", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      return { comments: (await listComments(db, s.workspaceId, params.id)) ?? [] };
    })
    .post(
      "/api/forms/:id/comments",
      async ({ request, params, body }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const { answers } = body;
        if (answers !== undefined && !isPlainObject(answers)) {
          return Response.json({ error: "answers must be an object" }, { status: 422 });
        }
        const result = await createComment(db, {
          workspaceId: s.workspaceId,
          formId: params.id,
          kind: body.kind ?? "comment",
          body: body.body,
          questionId: body.questionId,
          answers,
        });
        if (!result.ok) {
          return result.kind === "not_found"
            ? notFound()
            : Response.json(
                { error: result.message, code: "unknown_item", params: { id: body.questionId } },
                { status: 400 },
              );
        }
        return result.comment;
      },
      {
        body: t.Object({
          body: t.String({ minLength: 1, maxLength: 4000 }),
          kind: t.Optional(t.Union([t.Literal("comment"), t.Literal("wrong_path")])),
          questionId: t.Optional(t.String()),
          // Elysia would copy a string into an object of its UTF-16 halves before checking a Record.
          answers: t.Optional(t.Unknown()),
        }),
      },
    )
    .post(
      "/api/forms/:id/comments/:commentId/resolve",
      async ({ request, params, body }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const result = await resolveComment(db, {
          workspaceId: s.workspaceId,
          formId: params.id,
          commentId: params.commentId,
          resolution: body?.resolution,
        });
        return result.ok ? result.comment : notFound("Comment");
      },
      { body: t.Optional(t.Object({ resolution: t.Optional(t.String({ maxLength: 4000 })) })) },
    )
    .get("/api/forms/:id/history", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      return { items: await listHistory(db, params.id) };
    })
    .get("/api/forms/:id/revisions", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      return { revisions: (await listRevisions(db, s.workspaceId, params.id)) ?? [] };
    })
    .get(
      "/api/forms/:id/revisions/:n",
      async ({ request, params }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const revision = await getRevision(db, s.workspaceId, params.id, params.n);
        return revision ?? notFound("Revision");
      },
      { params: revisionParams },
    )
    .post(
      "/api/forms/:id/revisions/:n/revert",
      async ({ request, params }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const result = await revertToRevision(db, {
          workspaceId: s.workspaceId,
          formId: params.id,
          number: params.n,
          actor: { kind: "admin", label: s.current.user.name },
        });
        return result.ok ? { revision: result.revision } : notFound("Revision");
      },
      { params: revisionParams },
    )
    .patch(
      "/api/forms/:id/draft/text",
      async ({ request, params, body }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const result = await applyTextEdits(db, {
          workspaceId: s.workspaceId,
          formId: params.id,
          edits: body.edits,
          actorLabel: s.current.user.name,
        });
        if (result.ok) return { revision: result.revision, issues: result.issues };
        if (result.kind === "not_found") return notFound();
        if (result.kind === "refused") {
          return result.code === "text_conflict"
            ? Response.json(
                { error: result.message, code: result.code, current: result.current },
                { status: 409 },
              )
            : Response.json({ error: result.message, code: result.code }, { status: 400 });
        }
        return Response.json(
          {
            error: result.message,
            code: "text_edit_invalid",
            index: result.index,
            suggested_fix: result.suggested_fix,
          },
          { status: 400 },
        );
      },
      {
        body: t.Object({
          edits: t.Array(
            t.Object({
              id: t.String({ minLength: 1 }),
              field: t.String(),
              optionValue: t.Optional(t.String()),
              from: t.String(),
              value: t.String({ maxLength: 20_000 }),
            }),
            { minItems: 1, maxItems: 50 },
          ),
        }),
      },
    );
}
