import type { Database } from "@coforms/db";
import { walkItems, type Form, type Issue, type Operation } from "@coforms/engine";

import { applyDraftOperations, getForm, type ApplyResult } from "./forms";

export const TEXT_FIELDS = [
  "title",
  "description",
  "body",
  "caption",
  "welcome.title",
  "welcome.body",
  "ending.title",
  "ending.body",
  "option",
] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

export type TextEdit = {
  /** An item or section id, or `form` for the Form's own text. */
  id: string;
  field: string;
  optionValue?: string;
  value: string;
};

export type TextEditResult =
  | { ok: true; revision: number; issues: Issue[] }
  | { ok: false; kind: "not_found" }
  | {
      ok: false;
      kind: "refused";
      code: "text_field_refused" | "text_target_unknown";
      message: string;
    }
  | Extract<ApplyResult, { ok: false; kind: "operation" }>;

const isTextField = (field: string): field is TextField =>
  (TEXT_FIELDS as readonly string[]).includes(field);

/** Same defaults the respondent screens show when the card has no title of its own. */
const defaultEnding = (form: Form) => (form.language === "en" ? "Thank you" : "ขอบคุณ");

const refused = (
  code: "text_field_refused" | "text_target_unknown",
  message: string,
): TextEditResult => ({ ok: false, kind: "refused", code, message });

/**
 * Applies admin text patches as ONE admin Revision. Only text fields are accepted; each edit becomes an
 * `update_item` or `set_form` operation, so the engine still validates the result. Optional fields
 * (description, body, caption, card bodies) are removed when the value is empty.
 */
export async function applyTextEdits(
  db: Database,
  input: {
    workspaceId: string;
    formId: string;
    edits: readonly TextEdit[];
    actorLabel: string;
  },
): Promise<TextEditResult> {
  for (const e of input.edits) {
    if (!isTextField(e.field)) {
      return refused("text_field_refused", `"${e.field}" is not an editable text field`);
    }
  }
  const record = await getForm(db, input.workspaceId, input.formId);
  if (!record) return { ok: false, kind: "not_found" };
  const form = record.document;

  const options = new Map<string, { value: string; label: string }[]>();
  walkItems(form, (item) => {
    if ("options" in item) options.set(item.id, item.options);
  });

  const ops: Operation[] = [];
  // Option label edits accumulate per question and become one update_item each.
  const edited = new Map<string, { value: string; label: string }[]>();
  // Card edits in one request merge into one set_form per card.
  const cards: { welcome?: Record<string, unknown>; ending?: Record<string, unknown> } = {};
  for (const e of input.edits) {
    const field = e.field as TextField;
    if (field === "option") {
      const list = edited.get(e.id) ?? options.get(e.id);
      if (!list || !list.some((o) => o.value === e.optionValue)) {
        return refused("text_target_unknown", `${e.id} has no option "${e.optionValue}"`);
      }
      edited.set(
        e.id,
        list.map((o) => (o.value === e.optionValue ? { ...o, label: e.value } : o)),
      );
    } else if (e.id === "form") {
      if (field === "title") ops.push({ type: "set_form", title: e.value });
      else if (field.includes(".")) {
        const [card, key] = field.split(".") as ["welcome" | "ending", "title" | "body"];
        const draft = (cards[card] ??= {
          ...(form[card] ?? { title: card === "welcome" ? form.title : defaultEnding(form) }),
        });
        if (key === "body" && e.value === "") delete draft.body;
        else draft[key] = e.value;
      } else return refused("text_field_refused", `Form has no "${field}" text`);
    } else if (field.includes(".")) {
      return refused("text_field_refused", `"${field}" only applies to the Form`);
    } else {
      ops.push({
        type: "update_item",
        id: e.id,
        patch: { [field]: field === "title" || e.value !== "" ? e.value : null },
      });
    }
  }
  for (const [id, list] of edited) ops.push({ type: "update_item", id, patch: { options: list } });
  for (const [card, value] of Object.entries(cards)) {
    ops.push({ type: "set_form", [card]: value } as Operation);
  }

  const applied = await applyDraftOperations(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    ops,
    actor: { kind: "admin", label: input.actorLabel },
  });
  if (!applied.ok) return applied.kind === "operation" ? applied : { ok: false, kind: "not_found" };
  const touched = new Set(input.edits.map((e) => e.id));
  return {
    ok: true,
    revision: applied.revision,
    issues: applied.issues.filter((i) =>
      [i.location.questionId, i.location.itemId, i.location.sectionId].some(
        (id) => id !== undefined && touched.has(id),
      ),
    ),
  };
}
