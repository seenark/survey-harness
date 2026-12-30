import type { Database } from "@coforms/db";

import { publish } from "../events";

export type ActivityParams = Record<string, string | number | boolean | string[]>;

const str = (v: unknown) => String(v ?? "");
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : str(v));

/** English line for an activity entry; the web localises from kind + params, MCP shows this. */
export function renderActivity(kind: string, p: Record<string, unknown>): string {
  switch (kind) {
    case "form_created":
      return `created form "${str(p.title)}"`;
    case "add_item":
      return `added ${str(p.id)}`;
    case "update_item":
      return `updated ${str(p.id)}`;
    case "move_item":
      return `moved ${str(p.id)}`;
    case "delete_item":
      return `deleted ${str(p.id)}`;
    case "rename_id":
      return p.questionId
        ? `renamed option ${str(p.questionId)}.${str(p.from)} to ${str(p.to)}`
        : `renamed ${str(p.from)} to ${str(p.to)}`;
    case "set_condition":
      return `${p.set ? "set" : "removed"} ${str(p.field)} of ${str(p.path)}`;
    case "set_validations":
      return `${p.set ? "set" : "removed"} validation rules of ${str(p.id)}`;
    case "set_form":
      return `changed form settings (${list(p.fields)})`;
    case "add_image":
      return `added image ${str(p.id)} to the image library`;
    case "remove_image":
      return `removed image ${str(p.id)} from the image library`;
    case "operations_applied":
      return `applied ${str(p.count)} changes`;
    case "revert":
      return `reverted to revision ${str(p.toRevision)}`;
    case "test_added":
      return `added test "${str(p.name)}"`;
    case "test_updated":
      return `updated test "${str(p.name)}"`;
    case "test_deleted":
      return `deleted test "${str(p.name)}"`;
    case "test_saved_from_try":
      return `saved test "${str(p.name)}" from try mode`;
    case "tests_run":
      return `tests ${str(p.passing)}/${str(p.total)} passing`;
    case "publish_requested":
      return "publish requested";
    case "published":
      return `published v${str(p.version)}`;
    case "publish_cancelled":
      return "publish request cancelled";
    case "comment":
      return `comment added${p.questionId ? ` on ${str(p.questionId)}` : ""}`;
    case "wrong_path":
      return "path marked wrong";
    case "comment_resolved":
      return `resolved comment${p.questionId ? ` on ${str(p.questionId)}` : ""}`;
    default:
      // Any other kind is an engine issue code; `at` is the question, section or Condition it concerns.
      return `found ${kind.replaceAll("_", " ")}${p.at ? ` at ${str(p.at)}` : ""}`;
  }
}

/** Stores an entry outside a transaction and tells the Form's open pages. */
export async function recordActivity(
  db: Database,
  formId: string,
  kind: string,
  params: ActivityParams = {},
) {
  await db.activityEntry.create({ data: { formId, kind, params } });
  publish(formId, { type: "activity", kind, params });
}

export type ActivityRow = {
  id: string;
  kind: string;
  params: unknown;
  revisionId: string | null;
  createdAt: Date;
};

export const toActivity = (row: ActivityRow) => ({
  id: row.id,
  kind: row.kind,
  params: row.params,
  message: renderActivity(row.kind, row.params as Record<string, unknown>),
  revisionId: row.revisionId,
  createdAt: row.createdAt,
});
