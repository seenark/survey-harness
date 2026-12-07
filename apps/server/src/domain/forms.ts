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

function describeOperation(op: Operation): { summary: string; activity: string } {
  switch (op.type) {
    case "add_question":
      return {
        summary: `Added question ${op.question.id} to ${op.parentId}`,
        activity: `added ${op.question.id}`,
      };
    case "update_question":
      return {
        summary: `Updated ${op.questionId}: ${Object.keys(op.patch).join(", ") || "nothing"}`,
        activity: `updated ${op.questionId}`,
      };
    case "move":
      return {
        summary: `Moved ${op.questionId} to ${op.newParentId}${op.index === undefined ? "" : ` at position ${op.index}`}`,
        activity: `moved ${op.questionId}`,
      };
    case "delete_question":
      return {
        summary: `Deleted ${op.questionId}${op.force ? " (force: removed Conditions that read it)" : ""}`,
        activity: `deleted ${op.questionId}`,
      };
    case "rename_id":
      return {
        summary: `Renamed id ${op.from} to ${op.to}`,
        activity: `renamed ${op.from} to ${op.to}`,
      };
    case "rename_option_value":
      return {
        summary: `Renamed option value ${op.from} to ${op.to} on ${op.questionId}`,
        activity: `renamed option ${op.questionId}.${op.from} to ${op.to}`,
      };
    case "set_condition":
      return {
        summary: op.condition
          ? `Set ${op.field} of ${optionPath(op)} to \`${op.condition}\``
          : `Removed ${op.field} of ${optionPath(op)}`,
        activity: op.condition
          ? `set ${op.field} of ${optionPath(op)}`
          : `removed ${op.field} of ${optionPath(op)}`,
      };
    case "set_theme":
      return {
        summary: `Changed theme: ${Object.keys(op.theme).join(", ") || "nothing"}`,
        activity: "changed theme",
      };
    case "set_logo":
      return {
        summary: op.fileId ? `Set logo ${op.fileId}` : "Removed logo",
        activity: op.fileId ? "set logo" : "removed logo",
      };
    case "set_welcome":
      return {
        summary: op.welcome ? "Set welcome card" : "Removed welcome card",
        activity: op.welcome ? "set welcome card" : "removed welcome card",
      };
    case "set_ending":
      return {
        summary: op.ending ? "Set ending card" : "Removed ending card",
        activity: op.ending ? "set ending card" : "removed ending card",
      };
    case "set_title":
      return { summary: `Set title to "${op.title}"`, activity: `set title to "${op.title}"` };
  }
}

const issueKey = (i: Issue) => `${i.code}\u0000${JSON.stringify(i.location)}\u0000${i.message}`;

/** One short activity line per newly appeared error/warning, e.g. `found condition gap at q_rating = 2`. */
function describeIssue(issue: Issue): string {
  const gap = /^When (.+?), none of/.exec(issue.message);
  if (issue.code === "condition_gap" && gap) return `found condition gap at ${gap[1]}`;
  const what = issue.code.replaceAll("_", " ");
  const at = issue.location.questionId ?? issue.location.sectionId;
  return `found ${what}${at ? ` at ${at}` : ""}`;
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
  const lines: string[] = [];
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
    lines.push(activity);
    for (const issue of fresh) {
      const message = describeIssue(issue);
      await tx.activityEntry.create({ data: { formId, kind: issue.code, message } });
      lines.push(message);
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
    for (const message of lines) publish(formId, { type: "activity", message });
  }
  return result;
}
