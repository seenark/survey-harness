import { stripRichText, walkItems, type Form } from "@coforms/engine";
import type { Database } from "@coforms/db";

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

/** Where a note can attach: any item or Section of the Form (the column keeps its old name). */
function itemsById(document: Form): Map<string, FeedbackTarget> {
  const out = new Map<string, FeedbackTarget>();
  for (const s of document.sections) {
    out.set(s.id, { id: s.id, type: "section", title: stripRichText(s.title), show_if: s.show_if });
  }
  walkItems(document, (item) => {
    const title =
      "title" in item ? item.title : "body" in item ? item.body : "alt" in item ? item.alt : "";
    out.set(item.id, {
      id: item.id,
      type: item.type,
      title: stripRichText(title),
      show_if: item.show_if,
      ...("required_if" in item && item.required_if ? { required_if: item.required_if } : {}),
    });
  });
  return out;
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
  if (input.questionId !== undefined && !itemsById(form.document).has(input.questionId)) {
    return {
      ok: false,
      kind: "unknown_question",
      message: `No item or Section "${input.questionId}" in this Form.`,
    };
  }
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
      kind: input.kind,
      params: input.kind === "comment" && input.questionId ? { questionId: input.questionId } : {},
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
      params: existing.questionId ? { questionId: existing.questionId } : {},
    },
  });
  publish(input.formId, { type: "comments_changed" });
  return { ok: true, comment: toRecord(row) };
}

/** The item a note is about, as it stands in the Draft now. */
export type FeedbackTarget = {
  id: string;
  type: string;
  title: string;
  show_if?: string;
  required_if?: string;
};

export type FeedbackItem = CommentRecord & {
  /** The item or Section the note is about, when it still exists in the Draft. */
  item: FeedbackTarget | null;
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
  const items = itemsById(form.document);
  return rows.map((row) => ({
    ...toRecord(row),
    item: row.questionId ? (items.get(row.questionId) ?? null) : null,
  }));
}
