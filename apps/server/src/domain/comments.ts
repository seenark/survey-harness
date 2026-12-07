import { walkQuestions, type Form } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import { publish } from "../events";
import { getForm } from "./forms";

export type CommentRecord = {
  id: string;
  questionId: string | null;
  kind: "comment" | "wrong_path";
  body: string;
  answers: unknown;
  status: "open" | "resolved";
  resolution: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
};

const toRecord = (row: {
  id: string;
  questionId: string | null;
  kind: "comment" | "wrong_path";
  body: string;
  answers: unknown;
  status: "open" | "resolved";
  resolution: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}): CommentRecord => ({
  id: row.id,
  questionId: row.questionId,
  kind: row.kind,
  body: row.body,
  answers: row.answers,
  status: row.status,
  resolution: row.resolution,
  createdAt: row.createdAt,
  resolvedAt: row.resolvedAt,
});

async function owns(db: Database, workspaceId: string, formId: string) {
  return (
    (await db.form.findFirst({ where: { id: formId, workspaceId }, select: { id: true } })) !== null
  );
}

export async function listComments(
  db: Database,
  workspaceId: string,
  formId: string,
): Promise<CommentRecord[] | null> {
  if (!(await owns(db, workspaceId, formId))) return null;
  const rows = await db.comment.findMany({ where: { formId }, orderBy: { createdAt: "asc" } });
  return rows.map(toRecord);
}

export type CreateCommentResult =
  | { ok: true; comment: CommentRecord }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "unknown_question"; message: string };

function hasQuestion(document: Form, questionId: string): boolean {
  let found = false;
  walkQuestions(document, (q) => {
    if (q.id === questionId) found = true;
  });
  return found;
}

/** Records an admin's comment (or a try-mode "wrong path" note) on the Draft. */
export async function createComment(
  db: Database,
  input: {
    workspaceId: string;
    formId: string;
    kind: "comment" | "wrong_path";
    body: string;
    questionId?: string;
    answers?: Record<string, unknown>;
  },
): Promise<CreateCommentResult> {
  const form = await getForm(db, input.workspaceId, input.formId);
  if (!form) return { ok: false, kind: "not_found" };
  if (input.questionId !== undefined && !hasQuestion(form.document, input.questionId)) {
    return {
      ok: false,
      kind: "unknown_question",
      message: `No question "${input.questionId}" in this Form.`,
    };
  }
  const where = input.questionId ? ` on ${input.questionId}` : "";
  const row = await db.comment.create({
    data: {
      formId: input.formId,
      kind: input.kind,
      body: input.body,
      questionId: input.questionId ?? null,
      answers: input.answers === undefined ? undefined : (input.answers as object),
    },
  });
  await db.activityEntry.create({
    data: {
      formId: input.formId,
      kind: "comment",
      message: input.kind === "wrong_path" ? "path marked wrong" : `comment added${where}`,
    },
  });
  publish(input.formId, { type: "comments_changed" });
  return { ok: true, comment: toRecord(row) };
}

export type ResolveCommentResult =
  | { ok: true; comment: CommentRecord }
  | { ok: false; kind: "not_found" };

export async function resolveComment(
  db: Database,
  input: { workspaceId: string; formId: string; commentId: string; resolution?: string },
): Promise<ResolveCommentResult> {
  const existing = await db.comment.findFirst({
    where: { id: input.commentId, formId: input.formId, form: { workspaceId: input.workspaceId } },
  });
  if (!existing) return { ok: false, kind: "not_found" };
  const row = await db.comment.update({
    where: { id: existing.id },
    data: { status: "resolved", resolution: input.resolution ?? null, resolvedAt: new Date() },
  });
  await db.activityEntry.create({
    data: {
      formId: input.formId,
      kind: "comment_resolved",
      message: `resolved comment${existing.questionId ? ` on ${existing.questionId}` : ""}`,
    },
  });
  publish(input.formId, { type: "comments_changed" });
  return { ok: true, comment: toRecord(row) };
}

export type FeedbackItem = CommentRecord & {
  /** The question the note is about, when it still exists in the Draft. */
  question: {
    id: string;
    type: string;
    title: string;
    show_if?: string;
    required_if?: string;
  } | null;
};

/** Open comments and wrong-path notes, each with its question's current definition. */
export async function getOpenFeedback(
  db: Database,
  workspaceId: string,
  formId: string,
): Promise<FeedbackItem[] | null> {
  const form = await getForm(db, workspaceId, formId);
  if (!form) return null;
  const rows = await db.comment.findMany({
    where: { formId, status: "open" },
    orderBy: { createdAt: "asc" },
  });
  const questions = new Map<string, FeedbackItem["question"]>();
  walkQuestions(form.document, (q) =>
    questions.set(q.id, {
      id: q.id,
      type: q.type,
      title: q.title,
      show_if: q.show_if,
      required_if: q.required_if,
    }),
  );
  return rows.map((row) => ({
    ...toRecord(row),
    question: row.questionId ? (questions.get(row.questionId) ?? null) : null,
  }));
}
