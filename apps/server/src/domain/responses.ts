import {
  cleanSubmission,
  parseForm,
  type Form,
  type SubmissionError,
} from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";
type AnswersInput = Parameters<Database["response"]["create"]>[0]["data"]["answers"];

export type PublicForm = { versionNumber: number; document: Form };

function loadVersionDocument(document: unknown): Form {
  const parsed = parseForm(document);
  if (!parsed.ok)
    throw new Error(`Stored Version is not a valid Form: ${JSON.stringify(parsed.errors)}`);
  return parsed.form;
}

/** The latest published Version of the Form with this slug, or null when never published. */
export async function getPublicForm(db: Database, slug: string): Promise<PublicForm | null> {
  const version = await db.version.findFirst({
    where: { form: { slug } },
    orderBy: { number: "desc" },
  });
  if (!version) return null;
  return { versionNumber: version.number, document: loadVersionDocument(version.document) };
}

export type SubmitResult =
  | { ok: true; responseId: string }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "invalid"; errors: SubmissionError[] };

/**
 * Validates raw answers against the pinned Version and stores the cleaned result. The browser's
 * answers are never stored as sent: hidden answers are dropped and every value is re-checked.
 */
export async function submitResponse(
  db: Database,
  input: { slug: string; versionNumber: number; answers: Record<string, unknown> },
): Promise<SubmitResult> {
  const version = await db.version.findFirst({
    where: { number: input.versionNumber, form: { slug: input.slug } },
  });
  if (!version) return { ok: false, kind: "not_found" };

  const cleaned = cleanSubmission(loadVersionDocument(version.document), input.answers);
  if (!cleaned.ok) return { ok: false, kind: "invalid", errors: cleaned.errors };

  const response = await db.response.create({
    data: {
      formId: version.formId,
      versionId: version.id,
      // AnswerValue is JSON-serialisable; Prisma's input type cannot see through the record.
      answers: cleaned.answers as unknown as AnswersInput,
    },
    select: { id: true },
  });
  return { ok: true, responseId: response.id };
}
