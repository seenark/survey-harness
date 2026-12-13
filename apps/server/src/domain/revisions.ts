import { parseForm, type Form } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import { publish } from "../events";
import { toActivity } from "./activity";
import { stableStringify } from "./publish";
import type { Actor, RevisionOperation } from "./forms";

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
  operations: RevisionOperation[];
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
    select: {
      number: true,
      authorKind: true,
      authorLabel: true,
      operations: true,
      createdAt: true,
    },
  });
  return rows.map((r) => ({ ...r, operations: r.operations as RevisionOperation[] }));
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
    operations: row.operations as RevisionOperation[],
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
    const revision = await tx.revision.create({
      data: {
        formId,
        number,
        document,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        operations: [{ type: "revert", ids: [], detail: { toRevision: target } }],
      },
    });
    await tx.activityEntry.create({
      data: { formId, kind: "revert", params: { toRevision: target }, revisionId: revision.id },
    });
    return { ok: true, document, revision: number };
  });
  if (result.ok) {
    publish(formId, { type: "draft_changed", revision: result.revision });
    publish(formId, { type: "activity", kind: "revert", params: { toRevision: target } });
  }
  return result;
}

export type HistoryItem =
  | (RevisionSummary & {
      kind: "revision";
      publishedAsVersion: number | null;
      activity: ReturnType<typeof toActivity>[];
    })
  | { kind: "activity"; activity: ReturnType<typeof toActivity> };

/**
 * Revisions (with the activity they produced and the Version they went live as) merged with
 * activity that has no Revision, newest first. A Version belongs to the newest Revision whose
 * document equals it and that existed when it was published.
 */
export async function listHistory(db: Database, formId: string): Promise<HistoryItem[]> {
  const [revisions, entries, versions] = await Promise.all([
    db.revision.findMany({ where: { formId }, orderBy: { number: "desc" } }),
    db.activityEntry.findMany({
      where: { formId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.version.findMany({
      where: { formId },
      select: { number: true, document: true, publishedAt: true },
    }),
  ]);
  const published = new Map<string, number>();
  for (const v of versions) {
    const doc = stableStringify(v.document);
    const match = revisions.find(
      (r) => r.createdAt <= v.publishedAt && stableStringify(r.document) === doc,
    );
    if (match) published.set(match.id, v.number);
  }
  const byRevision = new Map<string, ReturnType<typeof toActivity>[]>();
  const items: HistoryItem[] = [];
  for (const e of entries) {
    if (!e.revisionId) {
      items.push({ kind: "activity", activity: toActivity(e) });
      continue;
    }
    const list = byRevision.get(e.revisionId) ?? [];
    list.push(toActivity(e));
    byRevision.set(e.revisionId, list);
  }
  for (const r of revisions) {
    items.push({
      kind: "revision",
      number: r.number,
      authorKind: r.authorKind,
      authorLabel: r.authorLabel,
      operations: r.operations as RevisionOperation[],
      createdAt: r.createdAt,
      publishedAsVersion: published.get(r.id) ?? null,
      activity: byRevision.get(r.id) ?? [],
    });
  }
  const time = (i: HistoryItem) => (i.kind === "revision" ? i.createdAt : i.activity.createdAt);
  return items.sort((a, b) => time(b).getTime() - time(a).getTime());
}
