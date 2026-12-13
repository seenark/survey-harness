import {
  parseForm,
  applyOperation,
  publishedIdsOf,
  validate,
  type Form,
  type Issue,
  type Operation,
} from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import { publish, publishWorkspace } from "../events";
import { toActivity, type ActivityParams } from "./activity";

export type Actor =
  | { kind: "ai"; clientId: string; label: string }
  | { kind: "admin"; label: string };

/** One authoring change recorded on a Revision. */
export type RevisionOperation = { type: string; ids: string[]; detail?: ActivityParams };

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
      activity: { create: { kind: "form_created", params: { title: input.title } } },
    },
    include: { draft: true },
  });
  publishWorkspace(input.workspaceId, { type: "form_created", formId: form.id });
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
    include: {
      draft: { select: { updatedAt: true } },
      versions: {
        orderBy: { number: "desc" },
        take: 1,
        select: { number: true, revisionNumber: true },
      },
      revisions: { orderBy: { number: "desc" }, take: 1, select: { number: true } },
      activity: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
      _count: { select: { responses: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return forms.map((f) => {
    const live = f.versions[0] ?? null;
    return {
      id: f.id,
      slug: f.slug,
      title: f.title,
      updatedAt: f.draft?.updatedAt ?? f.createdAt,
      liveVersion: live?.number ?? null,
      draftDiffers: !live || live.revisionNumber !== (f.revisions[0]?.number ?? 0),
      responseCount: f._count.responses,
      latestActivity: f.activity[0] ? toActivity(f.activity[0]) : null,
    };
  });
}

export type ApplyResult =
  | {
      ok: true;
      document: Form;
      revision: number;
      /** Validation issues of the Draft after this write. */
      issues: Issue[];
      /** Side effects of `force` beyond the request. */
      notes: string[];
    }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "operation"; message: string; suggested_fix: string };

const optionPath = (op: { questionId: string; optionValue?: string }) =>
  op.optionValue ? `${op.questionId}.options[${op.optionValue}]` : op.questionId;

/** What an Operation touched: stored on the Revision (`ids`, `detail`) and, as `detail`, on its activity entry. */
function describeOperation(op: Operation): Required<RevisionOperation> {
  const of = (ids: string[], detail: ActivityParams = {}): Required<RevisionOperation> => ({
    type: op.type,
    ids,
    detail,
  });
  switch (op.type) {
    case "add_question":
      return of([op.question.id], { questionId: op.question.id, parentId: op.parentId });
    case "update_question":
      return of([op.questionId], { questionId: op.questionId, fields: Object.keys(op.patch) });
    case "move":
      return of([op.questionId], {
        questionId: op.questionId,
        newParentId: op.newParentId,
        ...(op.index === undefined ? {} : { index: op.index }),
      });
    case "delete_question":
      return of([op.questionId], { questionId: op.questionId, force: Boolean(op.force) });
    case "rename_id":
      return of([op.to], { from: op.from, to: op.to });
    case "rename_option_value":
      return of([op.questionId], { questionId: op.questionId, from: op.from, to: op.to });
    case "set_condition":
      return of([op.questionId], {
        field: op.field,
        path: optionPath(op),
        set: Boolean(op.condition),
      });
    case "set_theme":
      return of([], { fields: Object.keys(op.theme) });
    case "set_logo":
      return of([], { set: Boolean(op.fileId) });
    case "set_welcome":
      return of([], { set: Boolean(op.welcome) });
    case "set_ending":
      return of([], { set: Boolean(op.ending) });
    case "set_title":
      return of([], { title: op.title });
  }
}

const issueKey = (i: Issue) => `${i.code}\u0000${JSON.stringify(i.location)}\u0000${i.message}`;

/** Activity params of a newly appeared issue: the engine's own params plus `at`, where it was found. */
function issueParams(issue: Issue): ActivityParams {
  const gap = /^When (.+?), none of/.exec(issue.message);
  const at =
    issue.code === "condition_gap" && gap
      ? gap[1]
      : (issue.location.questionId ?? issue.location.sectionId);
  return { ...issue.params, ...(at ? { at } : {}) };
}

/**
 * Applies one engine Operation to the Draft. Draft, Revision and ActivityEntries are written in one
 * transaction; the Draft row is locked so concurrent edits get consecutive Revision numbers.
 * Ids that a published Version already used cannot be renamed. Returns the validation issues of the
 * result and logs the error/warning issues this write introduced. Publishes `draft_changed` (and
 * `activity` per line) after the commit.
 */
export async function applyDraftOperation(
  db: Database,
  input: { workspaceId: string; formId: string; op: Operation; actor: Actor },
): Promise<ApplyResult> {
  const { workspaceId, formId, op, actor } = input;
  const lines: { kind: string; params: ActivityParams }[] = [];
  const result = await db.$transaction(async (tx): Promise<ApplyResult> => {
    const owned = await tx.form.findFirst({
      where: { id: formId, workspaceId },
      select: { id: true },
    });
    if (!owned) return { ok: false, kind: "not_found" };
    const rows = await tx.$queryRaw<{ document: unknown }[]>`
      SELECT "document" FROM "draft" WHERE "formId" = ${formId} FOR UPDATE`;
    if (rows.length === 0) return { ok: false, kind: "not_found" };

    const versions = await tx.version.findMany({ where: { formId }, select: { document: true } });
    const publishedIds = publishedIdsOf(versions.map((v) => loadDocument(v.document)));
    const before = loadDocument(rows[0]!.document);
    const applied = applyOperation(before, op, { publishedIds });
    if (!applied.ok) {
      return { ok: false, kind: "operation", ...applied.error };
    }

    const issues = validate(applied.form);
    const known = new Set(validate(before).map(issueKey));
    const fresh = issues.filter((i) => i.severity !== "suggestion" && !known.has(issueKey(i)));

    const last = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const operation = describeOperation(op);
    await tx.draft.update({ where: { formId }, data: { document: applied.form } });
    const revision = await tx.revision.create({
      data: {
        formId,
        number,
        document: applied.form,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        operations: [operation],
      },
    });
    const entries = [
      { kind: op.type, params: operation.detail },
      ...fresh.map((issue) => ({ kind: issue.code, params: issueParams(issue) })),
    ];
    for (const entry of entries) {
      await tx.activityEntry.create({ data: { formId, revisionId: revision.id, ...entry } });
      lines.push(entry);
    }
    return {
      ok: true,
      document: applied.form,
      revision: number,
      issues,
      notes: applied.notes ?? [],
    };
  });
  if (result.ok) {
    publish(formId, { type: "draft_changed", revision: result.revision });
    publishWorkspace(workspaceId, { type: "draft_changed", formId });
    for (const line of lines) publish(formId, { type: "activity", ...line });
  }
  return result;
}
