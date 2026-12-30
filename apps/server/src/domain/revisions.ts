import {
  applyOperations,
  isQuestion,
  parseForm,
  walkItems,
  type Form,
  type Operation,
} from "@coforms/engine";
import type { Database } from "@coforms/db";

import { publish, publishWorkspace } from "../events";
import { toActivity } from "./activity";
import { describeOperation, followRenames, type Actor, type RevisionOperation } from "./forms";

/** Revision numbers are a Postgres int4. */
export const MAX_REVISION_NUMBER = 2_147_483_647;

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

/** The names a question or option was published under. The Set object is its identity: renames keep it. */
type Published = Set<string>;
/** Who holds each section and item id (and each option value) in one Revision. */
type Names = Map<string, { self: Published; options: Map<string, Published> }>;
type RenameOperation = Extract<Operation, { type: "rename_id" }>;

function moveKey<V>(map: Map<string, V> | undefined, from: string, to: string) {
  const value = map?.get(from);
  if (value === undefined) return;
  map!.delete(from);
  map!.set(to, value);
}

/** `Names` of a Revision, from those of the document it was made from and what it recorded. */
function trackRevision(
  before: Names,
  operations: readonly RevisionOperation[],
  document: Form,
  isVersion: boolean,
): Names {
  const moved: Names = new Map(
    [...before].map(([id, n]) => [id, { self: n.self, options: new Map(n.options) }]),
  );
  for (const { type, detail = {} } of operations) {
    const { id, from, to, questionId } = detail;
    // A deleted id that comes back is someone else.
    // shortcut: not so for an id nested in a deleted group and re-added in the same batch.
    if (type === "delete_item") moved.delete(String(id));
    if (type !== "rename_id" || typeof from !== "string" || typeof to !== "string") continue;
    if (typeof questionId === "string") moveKey(moved.get(questionId)?.options, from, to);
    else moveKey(moved, from, to);
  }

  const names: Names = new Map();
  const see = (id: string, values: readonly string[], publish: boolean) => {
    const known = moved.get(id);
    const self: Published = known?.self ?? new Set();
    const options = new Map(values.map((v) => [v, known?.options.get(v) ?? new Set<string>()]));
    if (publish) {
      self.add(id);
      for (const [value, published] of options) published.add(value);
    }
    names.set(id, { self, options });
  };
  for (const s of document.sections) see(s.id, [], false);
  walkItems(document, (item) => {
    const values = "options" in item ? item.options.map((o) => o.value) : [];
    see(item.id, values, isVersion && isQuestion(item));
  });
  return names;
}

/**
 * `rename_id` operations that make all of `moves` at once. A move onto a name that something else
 * keeps is dropped; swaps go through temporary names.
 */
function renameOperations(
  moves: ReadonlyMap<string, string>,
  taken: Iterable<string>,
  questionId?: string,
): RenameOperation[] {
  const rest = new Map(moves);
  const occupied = new Set(taken);
  for (let dropped = true; dropped;) {
    dropped = false;
    const targets = new Set<string>();
    for (const [from, to] of rest) {
      if (targets.has(to) || (occupied.has(to) && !rest.has(to))) {
        dropped = rest.delete(from);
      } else targets.add(to);
    }
  }
  const op = (from: string, to: string): RenameOperation => ({
    type: "rename_id",
    from,
    to,
    questionId,
  });
  const pairs = [...rest];
  if (!pairs.some(([, to]) => rest.has(to))) return pairs.map(([from, to]) => op(from, to));
  // Padding with `_` keeps the name valid for ids and option values alike.
  const used = new Set([...occupied, ...rest.values()]);
  const swaps = pairs.map(([from, to]) => {
    let temporary = `${from}__swap`;
    while (used.has(temporary)) temporary += "_";
    used.add(temporary);
    return { from, to, temporary };
  });
  return [...swaps.map((s) => op(s.from, s.temporary)), ...swaps.map((s) => op(s.temporary, s.to))];
}

/** Renames that give the restored document the names its questions and options were published under. */
function toPublishedNames(restored: Names): RenameOperation[] {
  const target = (name: string, published: Published) =>
    published.has(name) ? undefined : [...published].at(-1);
  const ids = new Map<string, string>();
  const ops: RenameOperation[] = [];
  for (const [id, { self, options }] of restored) {
    const values = new Map<string, string>();
    for (const [value, published] of options) {
      const to = target(value, published);
      if (to !== undefined) values.set(value, to);
    }
    ops.push(...renameOperations(values, options.keys(), id));
    const to = target(id, self);
    if (to !== undefined) ids.set(id, to);
  }
  // Options first: they are addressed by the question's id before it changes.
  return [...ops, ...renameOperations(ids, restored.keys())];
}

/** Renames that take comments and Test cases from the Draft's names to the restored ones. */
function renamesBetween(draft: Names, restored: Names): RenameOperation[] {
  const restoredId = new Map([...restored].map(([id, n]) => [n.self, id]));
  const ids = new Map<string, string>();
  const ops: RenameOperation[] = [];
  for (const [id, { self, options }] of draft) {
    const to = restoredId.get(self);
    if (to === undefined) continue;
    if (to !== id) ids.set(id, to);
    const next = restored.get(to)!.options;
    const restoredValue = new Map([...next].map(([value, published]) => [published, value]));
    const values = new Map<string, string>();
    for (const [value, published] of options) {
      const now = restoredValue.get(published);
      if (now !== undefined && now !== value) values.set(value, now);
    }
    ops.push(...renameOperations(values, options.keys(), to));
  }
  // Ids first: the option renames above use the restored question id.
  return [...renameOperations(ids, draft.keys()), ...ops];
}

const revertedTo = (operations: readonly RevisionOperation[]) => {
  const to = operations.find((o) => o.type === "revert")?.detail?.toRevision;
  return typeof to === "number" ? to : undefined;
};

/**
 * The `target` Revision's document with published ids kept: answers are stored under them, so a
 * rename recorded after `target` is applied again. Also returns the renames comments and Test cases
 * have to follow. Revisions without rename details are restored as they are.
 */
async function restore(
  tx: Pick<Database, "revision" | "version">,
  formId: string,
  target: number,
  source: Form,
) {
  const unchanged = { document: source, renames: [], follow: [] };
  const history = await tx.revision.findMany({
    where: { formId },
    orderBy: { number: "desc" },
    select: { number: true, operations: true },
  });
  // A revert after the target may lead further back: track from the oldest document involved.
  let start = target;
  let renamed = false;
  for (const row of history) {
    if (row.number < start) break;
    const operations = row.operations as RevisionOperation[];
    start = Math.min(start, revertedTo(operations) ?? start);
    renamed ||= operations.some((o) => o.type === "rename_id");
  }
  if (!renamed) return unchanged;

  const versions = await tx.version.findMany({
    where: { formId },
    select: { revisionNumber: true },
  });
  const published = new Set(versions.map((v) => v.revisionNumber));
  const rows = await tx.revision.findMany({
    where: { formId, number: { gte: start } },
    orderBy: { number: "asc" },
    select: { number: true, operations: true, document: true },
  });
  const at = new Map<number, Names>();
  let draft: Names = new Map();
  for (const row of rows) {
    const operations = row.operations as RevisionOperation[];
    const from = revertedTo(operations);
    draft = trackRevision(
      (from === undefined ? undefined : at.get(from)) ?? draft,
      operations,
      // Only ids are read, and these documents were validated when they were written.
      row.document as Form,
      published.has(row.number),
    );
    at.set(row.number, draft);
  }

  const restored = at.get(target)!;
  const renames = toPublishedNames(restored);
  // No published-id context: the guard is per name, and each rename here starts from a name its own
  // question or option was never published under, even if another one was (a swap).
  const applied = applyOperations(source, renames);
  if (!applied.ok)
    throw new Error(`Revert could not keep a published id: ${applied.error.message}`);
  const recorded = renames.map(describeOperation);
  const follow = renamesBetween(draft, trackRevision(restored, recorded, applied.form, false));
  return { document: applied.form, renames: recorded, follow };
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
  let moved = { comments: false, tests: false };
  const result = await db.$transaction(async (tx): Promise<RevertResult> => {
    const source = await tx.revision.findFirst({
      where: { formId, number: target, form: { workspaceId } },
    });
    if (!source) return { ok: false, kind: "not_found" };
    const locked = await tx.$queryRaw<{ formId: string }[]>`
      SELECT "formId" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false, kind: "not_found" };

    const { document, renames, follow } = await restore(
      tx,
      formId,
      target,
      loadDocument(source.document),
    );
    const last = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    await tx.draft.update({ where: { formId }, data: { document } });
    moved = await followRenames(tx, formId, follow);
    const revision = await tx.revision.create({
      data: {
        formId,
        number,
        document,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        operations: [{ type: "revert", ids: [], detail: { toRevision: target } }, ...renames],
      },
    });
    await tx.activityEntry.create({
      data: { formId, kind: "revert", params: { toRevision: target }, revisionId: revision.id },
    });
    return { ok: true, document, revision: number };
  });
  if (result.ok) {
    publish(formId, { type: "draft_changed", revision: result.revision });
    publishWorkspace(workspaceId, { type: "draft_changed", formId });
    if (moved.comments) publish(formId, { type: "comments_changed" });
    if (moved.tests) publish(formId, { type: "tests_changed" });
    publish(formId, { type: "activity", kind: "revert", params: { toRevision: target } });
  }
  return result;
}

export type HistoryItem = (
  | (RevisionSummary & {
      kind: "revision";
      publishedAsVersion: number | null;
      activity: ReturnType<typeof toActivity>[];
    })
  | { kind: "activity"; activity: ReturnType<typeof toActivity> }
) & {
  /** Titles the items this entry is about had when it was recorded, by id. */
  titles: Record<string, string>;
};

/** Titles of every Section and item of a stored Revision document. */
function titlesIn(document: unknown): Map<string, string> {
  // Not parsed: the document was validated when written, and old ones must keep rendering.
  const form = document as Form;
  const titles = new Map<string, string>();
  for (const section of form.sections) {
    if (section.title) titles.set(section.id, section.title);
  }
  walkItems(form, (item) => {
    if ("title" in item && item.title) titles.set(item.id, item.title);
  });
  return titles;
}

/**
 * Revisions (with the activity they produced and the Version they went live as) merged with
 * activity that has no Revision, newest first. A Version belongs to the Revision it was
 * published from. Ids are named from the Revision's own document, or the one before it for
 * what that change removed; loose activity uses the Revision current at its time.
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
      select: { number: true, revisionNumber: true },
    }),
  ]);
  const cache: Map<string, string>[] = [];
  /** `index` counts from the newest Revision. */
  const titlesAt = (index: number) => {
    const revision = revisions[index];
    return revision ? (cache[index] ??= titlesIn(revision.document)) : undefined;
  };
  const pick = (index: number, ids: unknown[]) => {
    const titles: Record<string, string> = {};
    for (const id of ids) {
      if (typeof id !== "string") continue;
      const title = titlesAt(index)?.get(id) ?? titlesAt(index + 1)?.get(id);
      if (title !== undefined) titles[id] = title;
    }
    return titles;
  };
  const subjects = ({ params }: { params: unknown }) => {
    const { questionId, at } = params as Record<string, unknown>;
    return [questionId, at];
  };

  const published = new Map(versions.map((v) => [v.revisionNumber, v.number]));
  const byRevision = new Map<string, ReturnType<typeof toActivity>[]>();
  const items: HistoryItem[] = [];
  for (const e of entries) {
    if (!e.revisionId) {
      const activity = toActivity(e);
      const current = revisions.findIndex((r) => r.createdAt <= e.createdAt);
      const titles = current < 0 ? {} : pick(current, subjects(activity));
      items.push({ kind: "activity", activity, titles });
      continue;
    }
    const list = byRevision.get(e.revisionId) ?? [];
    list.push(toActivity(e));
    byRevision.set(e.revisionId, list);
  }
  for (const [index, r] of revisions.entries()) {
    const operations = r.operations as RevisionOperation[];
    const activity = byRevision.get(r.id) ?? [];
    items.push({
      kind: "revision",
      number: r.number,
      authorKind: r.authorKind,
      authorLabel: r.authorLabel,
      operations,
      createdAt: r.createdAt,
      publishedAsVersion: published.get(r.number) ?? null,
      activity,
      titles: pick(index, [...operations.flatMap((o) => o.ids), ...activity.flatMap(subjects)]),
    });
  }
  const time = (i: HistoryItem) => (i.kind === "revision" ? i.createdAt : i.activity.createdAt);
  return items.sort((a, b) => time(b).getTime() - time(a).getTime());
}
