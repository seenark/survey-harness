import { parseForm, type Form } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import { publish } from "../events";
import type { Actor } from "./forms";

function loadDocument(document: unknown): Form {
  const parsed = parseForm(document);
  if (!parsed.ok) {
    throw new Error(`Stored document is not a valid Form: ${JSON.stringify(parsed.errors)}`);
  }
  return parsed.form;
}

export type RevisionSummary = {
  number: number;
  authorKind: "ai" | "admin";
  authorLabel: string;
  summary: string;
  createdAt: Date;
};

export async function listRevisions(
  db: Database,
  workspaceId: string,
  formId: string,
): Promise<RevisionSummary[] | null> {
  const form = await db.form.findFirst({
    where: { id: formId, workspaceId },
    select: { id: true },
  });
  if (!form) return null;
  const rows = await db.revision.findMany({
    where: { formId },
    orderBy: { number: "desc" },
    select: { number: true, authorKind: true, authorLabel: true, summary: true, createdAt: true },
  });
  return rows;
}

export async function getRevision(
  db: Database,
  workspaceId: string,
  formId: string,
  number: number,
): Promise<(RevisionSummary & { document: Form }) | null> {
  const row = await db.revision.findFirst({
    where: { formId, number, form: { workspaceId } },
  });
  if (!row) return null;
  return {
    number: row.number,
    authorKind: row.authorKind,
    authorLabel: row.authorLabel,
    summary: row.summary,
    createdAt: row.createdAt,
    document: loadDocument(row.document),
  };
}

export type RevertResult =
  | { ok: true; document: Form; revision: number }
  | { ok: false; kind: "not_found" };

/** Copies a past Revision's document into the Draft as a NEW Revision; history is never rewritten. */
export async function revertToRevision(
  db: Database,
  input: { workspaceId: string; formId: string; number: number; actor: Actor },
): Promise<RevertResult> {
  const { workspaceId, formId, number: target, actor } = input;
  const result = await db.$transaction(async (tx): Promise<RevertResult> => {
    const source = await tx.revision.findFirst({
      where: { formId, number: target, form: { workspaceId } },
    });
    if (!source) return { ok: false, kind: "not_found" };
    const locked = await tx.$queryRaw<{ formId: string }[]>`
      SELECT "formId" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false, kind: "not_found" };

    const document = loadDocument(source.document);
    const last = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    await tx.draft.update({ where: { formId }, data: { document } });
    await tx.revision.create({
      data: {
        formId,
        number,
        document,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        summary: `Reverted to revision ${target}`,
      },
    });
    await tx.activityEntry.create({
      data: { formId, kind: "revert", message: `reverted to revision ${target}` },
    });
    return { ok: true, document, revision: number };
  });
  if (result.ok) publish(formId, { type: "draft_changed", revision: result.revision });
  return result;
}
