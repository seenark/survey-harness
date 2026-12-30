import {
  parseForm,
  applyOperations,
  publishedIdsOf,
  renameAnswers,
  renameExpectations,
  stripRichText,
  validate,
  walkItems,
  type Answers,
  type Form,
  type FormImage,
  type Issue,
  type Operation,
  type Rename,
  type TestCase,
} from "@coforms/engine";
import type { Database } from "@coforms/db";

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
    sections: [{ id: "s_main", title: "Main", items: [] }],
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

/**
 * Per Form: the Draft's title, and whether the Draft differs from the live Version (true when there
 * is none). Compared in the database, where jsonb equality ignores key order.
 */
export async function draftSummaries(db: Pick<Database, "$queryRaw">, formIds: string[]) {
  const rows = await db.$queryRaw<{ formId: string; title: string; draftDiffers: boolean }[]>`
    SELECT d."formId", d."document"->>'title' AS "title",
      d."document" IS DISTINCT FROM (
        SELECT v."document" FROM "version" v
        WHERE v."formId" = d."formId" ORDER BY v."number" DESC LIMIT 1
      ) AS "draftDiffers"
    FROM "draft" d WHERE d."formId" = ANY(${formIds})`;
  return new Map(
    rows.map((r) => [r.formId, { title: stripRichText(r.title), draftDiffers: r.draftDiffers }]),
  );
}

export async function listForms(db: Database, workspaceId: string) {
  const forms = await db.form.findMany({
    where: { workspaceId },
    include: {
      draft: { select: { updatedAt: true } },
      versions: { orderBy: { number: "desc" }, take: 1, select: { number: true } },
      activity: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
      _count: { select: { responses: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const summaries = await draftSummaries(
    db,
    forms.map((f) => f.id),
  );
  return forms.map((f) => ({
    id: f.id,
    slug: f.slug,
    ...summaries.get(f.id)!,
    updatedAt: f.draft?.updatedAt ?? f.createdAt,
    liveVersion: f.versions[0]?.number ?? null,
    responseCount: f._count.responses,
    latestActivity: f.activity[0] ? toActivity(f.activity[0]) : null,
  }));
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
  | {
      ok: false;
      kind: "operation";
      /** Position in `ops` of the operation that was refused. Nothing was applied. */
      index: number;
      message: string;
      suggested_fix: string;
      /** Set when `removeImages` named an image that is still in use; `items` are the ids that use it. */
      inUse?: { imageId: string; items: string[] };
    };

type ApplyInput<Ops> = {
  workspaceId: string;
  formId: string;
  ops: Ops;
  actor: Actor;
  images?: readonly FormImage[];
  removeImages?: readonly string[];
};
type BuildOperations<R> = (locked: Form) => readonly Operation[] | { refusal: R };
type Refused<R> = { ok: false; kind: "refused"; refusal: R };

const optionPath = (op: { id: string; optionValue?: string }) =>
  op.optionValue ? `${op.id}.options[${op.optionValue}]` : op.id;

/** What an Operation touched: stored on the Revision (`ids`, `detail`) and, as `detail`, on its activity entry. */
export function describeOperation(op: Operation): Required<RevisionOperation> {
  const of = (ids: string[], detail: ActivityParams = {}): Required<RevisionOperation> => ({
    type: op.type,
    ids,
    detail,
  });
  switch (op.type) {
    case "add_item":
      return of([op.item.id], {
        id: op.item.id,
        ...(op.parentId === undefined ? {} : { parentId: op.parentId }),
      });
    case "update_item":
      return of([op.id], { id: op.id, fields: Object.keys(op.patch) });
    case "move_item":
      return of([op.id], {
        id: op.id,
        ...(op.newParentId === undefined ? {} : { newParentId: op.newParentId }),
        ...(op.index === undefined ? {} : { index: op.index }),
      });
    case "delete_item":
      return of([op.id], { id: op.id, force: Boolean(op.force) });
    case "rename_id":
      return op.questionId === undefined
        ? of([op.to], { from: op.from, to: op.to })
        : of([op.questionId], { questionId: op.questionId, from: op.from, to: op.to });
    case "set_condition":
      return of([op.id], {
        id: op.id,
        field: op.field,
        path: optionPath(op),
        set: Boolean(op.condition),
      });
    case "set_validations":
      return of([op.questionId], { id: op.questionId, set: Boolean(op.validations?.length) });
    case "set_form": {
      const { type: _type, ...fields } = op;
      return of([], { fields: Object.keys(fields) });
    }
  }
}

/** Ids of everything in the Form that points at an image: `logo`, `cover`, image items and questions with option images. */
export function imageUsers(form: Form, imageId: string): string[] {
  const users: string[] = [];
  if (form.logo?.image === imageId) users.push("logo");
  if (form.cover?.image === imageId) users.push("cover");
  walkItems(form, (item) => {
    if (item.type === "image" && item.image === imageId) users.push(item.id);
    else if ("options" in item && item.options.some((o) => o.image === imageId))
      users.push(item.id);
  });
  return users;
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
 * Moves stored comments and Test cases along with `renames`, applied to each row in order so that swaps
 * within one batch come out right. Returns which of the two changed.
 */
export async function followRenames(
  db: Pick<Database, "comment" | "testCase">,
  formId: string,
  renames: readonly Rename[],
): Promise<{ comments: boolean; tests: boolean }> {
  const changed = { comments: false, tests: false };
  if (renames.length === 0) return changed;

  for (const row of await db.comment.findMany({ where: { formId } })) {
    let { questionId } = row;
    let answers = row.answers as Answers | null;
    for (const rename of renames) {
      if (rename.questionId === undefined && questionId === rename.from) questionId = rename.to;
      if (answers) answers = renameAnswers(answers, rename);
    }
    if (questionId === row.questionId && JSON.stringify(answers) === JSON.stringify(row.answers)) {
      continue;
    }
    await db.comment.update({
      where: { id: row.id },
      data: { questionId, ...(answers ? { answers: answers as object } : {}) },
    });
    changed.comments = true;
  }

  for (const row of await db.testCase.findMany({ where: { formId } })) {
    let answers = row.answers as Answers;
    let expect = row.expect as TestCase["expect"];
    for (const rename of renames) {
      answers = renameAnswers(answers, rename);
      expect = renameExpectations(expect, rename);
    }
    if (
      JSON.stringify(answers) === JSON.stringify(row.answers) &&
      JSON.stringify(expect) === JSON.stringify(row.expect)
    ) {
      continue;
    }
    await db.testCase.update({
      where: { id: row.id },
      data: { answers: answers as object, expect: expect as object },
    });
    changed.tests = true;
  }
  return changed;
}

/**
 * Applies engine Operations to the Draft as one unit: one Revision whose `operations` lists each of them,
 * one activity entry (plus one per new issue) and one `draft_changed` event. If any operation is refused
 * nothing is written and the failing index is returned. `images` are added to the Form's image library
 * first (for ops that point at them); `removeImages` are dropped from it last, and refused with `inUse`
 * while something still points at them. Library changes are recorded in the same Revision. Draft, Revision and ActivityEntries are written
 * in one transaction; the Draft row is locked so concurrent edits get consecutive Revision numbers.
 * Ids that a published Version already used cannot be renamed. Comments and Test cases follow a rename in
 * the same transaction. Returns the validation issues of the result and logs the error/warning issues this
 * write introduced. `ops` may instead be built from the locked Draft, so nothing can change in between;
 * that function may refuse, and when it returns no operations nothing is written.
 */
export function applyDraftOperations(
  db: Database,
  input: ApplyInput<readonly Operation[]>,
): Promise<ApplyResult>;
export function applyDraftOperations<R>(
  db: Database,
  input: ApplyInput<BuildOperations<R>>,
): Promise<ApplyResult | Refused<R>>;
export async function applyDraftOperations<R>(
  db: Database,
  input: ApplyInput<readonly Operation[] | BuildOperations<R>>,
): Promise<ApplyResult | Refused<R>> {
  const { workspaceId, formId, actor } = input;
  const lines: { kind: string; params: ActivityParams }[] = [];
  let moved = { comments: false, tests: false };
  const result = await db.$transaction(async (tx): Promise<ApplyResult | Refused<R>> => {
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
    const stored = loadDocument(rows[0]!.document);
    const built = typeof input.ops === "function" ? input.ops(stored) : input.ops;
    if ("refusal" in built) return { ok: false, kind: "refused", refusal: built.refusal };
    const ops = built;
    const before: Form = input.images?.length
      ? { ...stored, images: [...(stored.images ?? []), ...input.images] }
      : stored;
    const applied = applyOperations(before, ops, { publishedIds });
    if (!applied.ok) {
      return { ok: false, kind: "operation", index: applied.index, ...applied.error };
    }
    for (const imageId of input.removeImages ?? []) {
      if (!applied.form.images?.some((i) => i.id === imageId)) {
        return {
          ok: false,
          kind: "operation",
          index: 0,
          message: `There is no image ${imageId} in the image library`,
          suggested_fix: "List the images of the Form and use one of their ids",
        };
      }
      const items = imageUsers(applied.form, imageId);
      if (items.length > 0) {
        return {
          ok: false,
          kind: "operation",
          index: 0,
          message: `Image ${imageId} is still used by ${items.join(", ")}`,
          suggested_fix: "Remove the image from those items first, then remove it from the library",
          inUse: { imageId, items },
        };
      }
    }
    const gone = new Set(input.removeImages);
    const form: Form = gone.size
      ? { ...applied.form, images: applied.form.images!.filter((i) => !gone.has(i.id)) }
      : applied.form;

    const issues = validate(form);
    const known = new Set(validate(before).map(issueKey));
    const fresh = issues.filter((i) => i.severity !== "suggestion" && !known.has(issueKey(i)));

    const last = await tx.revision.aggregate({ where: { formId }, _max: { number: true } });
    if (typeof input.ops === "function" && ops.length === 0) {
      return { ok: true, document: form, revision: last._max.number ?? 0, issues, notes: [] };
    }
    const number = (last._max.number ?? 0) + 1;
    const library = (type: string, ids: readonly string[]): Required<RevisionOperation>[] =>
      ids.map((id) => ({ type, ids: [id], detail: { id } }));
    const operations = [
      ...library(
        "add_image",
        (input.images ?? []).map((i) => i.id),
      ),
      ...ops.map(describeOperation),
      ...library("remove_image", input.removeImages ?? []),
    ];
    await tx.draft.update({ where: { formId }, data: { document: form } });
    moved = await followRenames(
      tx,
      formId,
      ops.filter((op) => op.type === "rename_id"),
    );
    const revision = await tx.revision.create({
      data: {
        formId,
        number,
        document: form,
        authorKind: actor.kind,
        authorClientId: actor.kind === "ai" ? actor.clientId : null,
        authorLabel: actor.label,
        operations,
      },
    });
    const entries = [
      operations.length === 1
        ? { kind: operations[0]!.type, params: operations[0]!.detail }
        : {
            kind: "operations_applied",
            params: { count: operations.length, ids: operations.flatMap((o) => o.ids) },
          },
      ...fresh.map((issue) => ({ kind: issue.code, params: issueParams(issue) })),
    ];
    for (const entry of entries) {
      await tx.activityEntry.create({ data: { formId, revisionId: revision.id, ...entry } });
      lines.push(entry);
    }
    return {
      ok: true,
      document: form,
      revision: number,
      issues,
      notes: applied.notes ?? [],
    };
  });
  if (result.ok && lines.length > 0) {
    publish(formId, { type: "draft_changed", revision: result.revision });
    publishWorkspace(workspaceId, { type: "draft_changed", formId });
    if (moved.comments) publish(formId, { type: "comments_changed" });
    if (moved.tests) publish(formId, { type: "tests_changed" });
    for (const line of lines) publish(formId, { type: "activity", ...line });
  }
  return result;
}
