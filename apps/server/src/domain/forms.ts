import { parseForm, applyOperation, type Form, type Operation } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import { publish } from "../events";

export type Actor =
  | { kind: "ai"; clientId: string; label: string }
  | { kind: "admin"; label: string };

export type FormRecord = {
  id: string;
  slug: string;
  title: string;
  document: Form;
  updatedAt: Date;
};

const SLUG_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

/** Short random public identifier; 32^10 values, collisions are not a practical concern. */
function newSlug(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => SLUG_ALPHABET[b % SLUG_ALPHABET.length]).join("");
}

function emptyForm(title: string): Form {
  return {
    schemaVersion: 1,
    title,
    sections: [{ id: "s_main", title: "Main", questions: [] }],
  };
}

function loadDocument(document: unknown): Form {
  const parsed = parseForm(document);
  if (!parsed.ok) {
    throw new Error(`Stored Draft is not a valid Form: ${JSON.stringify(parsed.errors)}`);
  }
  return parsed.form;
}

/** Creates a Form with an empty Draft (one section, `s_main`). */
export async function createForm(
  db: Database,
  input: { workspaceId: string; title: string },
): Promise<FormRecord> {
  const document = emptyForm(input.title);
  const form = await db.form.create({
    data: {
      workspaceId: input.workspaceId,
      slug: newSlug(),
      title: input.title,
      draft: { create: { document } },
      activity: { create: { kind: "form_created", message: `created form "${input.title}"` } },
    },
    include: { draft: true },
  });
  return {
    id: form.id,
    slug: form.slug,
    title: form.title,
    document,
    updatedAt: form.draft!.updatedAt,
  };
}

/** The Form and its Draft, or null when it does not exist in this workspace. */
export async function getForm(
  db: Database,
  workspaceId: string,
  formId: string,
): Promise<FormRecord | null> {
  const form = await db.form.findFirst({
    where: { id: formId, workspaceId },
    include: { draft: true },
  });
  if (!form?.draft) return null;
  return {
    id: form.id,
    slug: form.slug,
    title: form.title,
    document: loadDocument(form.draft.document),
    updatedAt: form.draft.updatedAt,
  };
}

export async function listForms(db: Database, workspaceId: string) {
  const forms = await db.form.findMany({
    where: { workspaceId },
    include: { draft: { select: { updatedAt: true } } },
    orderBy: { createdAt: "desc" },
  });
  return forms.map((f) => ({
    id: f.id,
    slug: f.slug,
    title: f.title,
    updatedAt: f.draft?.updatedAt ?? f.createdAt,
  }));
}

export type ApplyResult =
  | { ok: true; document: Form; revision: number }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "operation"; message: string; suggested_fix: string };

function describeOperation(op: Operation): { summary: string; activity: string } {
  if (op.type === "add_question") {
    return {
      summary: `Added question ${op.question.id} to ${op.parentId}`,
      activity: `added ${op.question.id}`,
    };
  }
  // Operations added by later phases get a specific line when their tool lands.
  return { summary: `Applied ${op.type}`, activity: `applied ${op.type}` };
}

/**
 * Applies one engine Operation to the Draft. Draft, Revision and ActivityEntry are written in one
 * transaction; the Draft row is locked so concurrent edits get consecutive Revision numbers.
 * Publishes a `draft_changed` event after the commit.
 */
export async function applyDraftOperation(
  db: Database,
  input: { workspaceId: string; formId: string; op: Operation; actor: Actor },
): Promise<ApplyResult> {
  const { workspaceId, formId, op, actor } = input;
  const result = await db.$transaction(async (tx): Promise<ApplyResult> => {
    const owned = await tx.form.findFirst({
      where: { id: formId, workspaceId },
      select: { id: true },
    });
    if (!owned) return { ok: false, kind: "not_found" };
    const rows = await tx.$queryRaw<{ document: unknown }[]>`
      SELECT "document" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (rows.length === 0) return { ok: false, kind: "not_found" };

    const applied = applyOperation(loadDocument(rows[0]!.document), op);
    if (!applied.ok) {
      return { ok: false, kind: "operation", ...applied.error };
    }

    const last = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const { summary, activity } = describeOperation(op);
    await tx.draft.update({ where: { formId }, data: { document: applied.form } });
    await tx.revision.create({
      data: {
        formId,
        number,
        document: applied.form,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        summary,
      },
    });
    await tx.activityEntry.create({ data: { formId, kind: op.type, message: activity } });
    return { ok: true, document: applied.form, revision: number };
  });
  if (result.ok) publish(formId, { type: "draft_changed", revision: result.revision });
  return result;
}
