import { cleanSubmission, TestCase } from "@coforms/engine";
import { Elysia, t } from "elysia";

import { submissionErrors } from "../domain/partials";
import { getDraftStatus } from "../domain/status";
import { upsertTestCase } from "../domain/test-cases";
import type { PreviewRouteDeps } from "./preview";

const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });
const notFound = () => Response.json({ error: "Form not found" }, { status: 404 });

/** Try mode: test responses against the Draft, and "save as test" from the preview page. */
export function tryRoutes({ db, sessionWorkspace }: PreviewRouteDeps) {
  const scoped = async (request: Request, formId: string) => {
    const current = await sessionWorkspace(request);
    if (!current) return { error: unauthorized() } as const;
    const owned = await db.form.findFirst({
      where: { id: formId, workspaceId: current.workspace.id },
      select: { id: true },
    });
    if (!owned) return { error: notFound() } as const;
    return { workspaceId: current.workspace.id } as const;
  };

  return new Elysia()
    .get("/api/forms/:id/test-responses", async ({ request, params }) => {
      const s = await scoped(request, params.id);
      if ("error" in s) return s.error;
      const [count, rows] = await Promise.all([
        db.testResponse.count({ where: { formId: params.id } }),
        db.testResponse.findMany({
          where: { formId: params.id },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
      ]);
      return {
        count,
        testResponses: rows.map((r) => ({
          id: r.id,
          answers: r.answers,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    })
    .post(
      "/api/forms/:id/test-responses",
      async ({ request, params, body, status }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const draft = await getDraftStatus(db, params.id);
        if (!draft) return notFound();
        const cleaned = cleanSubmission(draft.document, body.answers);
        if (!cleaned.ok) return status(422, { errors: submissionErrors(cleaned) });
        const row = await db.testResponse.create({
          data: { formId: params.id, answers: cleaned.answers as object },
        });
        return status(201, { testResponseId: row.id });
      },
      { body: t.Object({ answers: t.Record(t.String(), t.Unknown()) }) },
    )
    .post(
      "/api/forms/:id/test-cases",
      async ({ request, params, body, status }) => {
        const s = await scoped(request, params.id);
        if ("error" in s) return s.error;
        const parsed = TestCase.safeParse(body);
        if (!parsed.success) {
          return status(400, { error: parsed.error.issues.map((i) => i.message).join("; ") });
        }
        const result = await upsertTestCase(db, {
          workspaceId: s.workspaceId,
          formId: params.id,
          testCase: parsed.data,
          fromTry: true,
        });
        if (!result.ok) {
          return result.kind === "not_found"
            ? notFound()
            : status(400, { error: result.message, suggested_fix: result.suggested_fix });
        }
        const passed = result.status.tests.results.find((r) => r.name === parsed.data.name)?.passed;
        return status(201, { created: result.created, passed: passed ?? false });
      },
      {
        body: t.Object({
          name: t.String({ minLength: 1, maxLength: 200 }),
          answers: t.Record(t.String(), t.Unknown()),
          expect: t.Object({
            visible: t.Optional(t.Array(t.String())),
            hidden: t.Optional(t.Array(t.String())),
            required: t.Optional(t.Array(t.String())),
            options: t.Optional(t.Record(t.String(), t.Array(t.String()))),
          }),
        }),
      },
    );
}
