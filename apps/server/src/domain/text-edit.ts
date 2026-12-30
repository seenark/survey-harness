import type { Database } from "@coforms/db";
import { walkItems, type Form, type Issue, type Operation } from "@coforms/engine";

import { applyDraftOperations, type ApplyResult } from "./forms";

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
  /** The text the editor opened with; the edit is refused if the Draft no longer holds it. */
  from: string;
  value: string;
};

type Refusal =
  | { code: "text_field_refused" | "text_target_unknown"; message: string }
  | { code: "text_conflict"; message: string; current: string };

export type TextEditResult =
  | { ok: true; revision: number; issues: Issue[] }
  | { ok: false; kind: "not_found" }
  | ({ ok: false; kind: "refused" } & Refusal)
  | Extract<ApplyResult, { ok: false; kind: "operation" }>;

const isTextField = (field: string): field is TextField =>
  (TEXT_FIELDS as readonly string[]).includes(field);

/** Same defaults the respondent screens show when the card has no title of its own. */
const defaultEnding = (form: Form) => (form.language === "en" ? "Thank you" : "ขอบคุณ");

const refuse = (code: "text_field_refused" | "text_target_unknown", message: string) => ({
  refusal: { code, message },
});

/** The text an edit would replace, `""` when unset, or undefined when its target is gone. */
function currentText(form: Form, edit: TextEdit): string | undefined {
  if (edit.id === "form") {
    switch (edit.field) {
      case "title":
        return form.title;
      case "welcome.title":
        return form.welcome?.title ?? form.title;
      case "welcome.body":
        return form.welcome?.body ?? "";
      case "ending.title":
        return form.ending?.title ?? defaultEnding(form);
      case "ending.body":
        return form.ending?.body ?? "";
      default:
        return undefined;
    }
  }
  let target: object | undefined = form.sections.find((s) => s.id === edit.id);
  walkItems(form, (item) => {
    if (item.id === edit.id) target = item;
  });
  if (!target) return undefined;
  if (edit.field !== "option") {
    return (target as Record<string, string | undefined>)[edit.field] ?? "";
  }
  const options = "options" in target ? (target.options as { value: string; label: string }[]) : [];
  return options.find((o) => o.value === edit.optionValue)?.label;
}

/** The operations for `edits` on the locked Draft, touching only the named texts. */
function textOperations(
  form: Form,
  edits: readonly TextEdit[],
): Operation[] | { refusal: Refusal } {
  const options = new Map<string, { value: string; label: string }[]>();
  walkItems(form, (item) => {
    if ("options" in item) options.set(item.id, item.options);
  });

  const ops: Operation[] = [];
  // Option label edits accumulate per question and become one update_item each.
  const edited = new Map<string, { value: string; label: string }[]>();
  // Card edits in one request merge into one set_form per card.
  const cards: { welcome?: Record<string, unknown>; ending?: Record<string, unknown> } = {};
  for (const e of edits) {
    const field = e.field as TextField;
    if (e.id === "form" && field !== "option") {
      if (field !== "title" && !field.includes(".")) {
        return refuse("text_field_refused", `Form has no "${field}" text`);
      }
    } else if (field.includes(".")) {
      return refuse("text_field_refused", `"${field}" only applies to the Form`);
    }
    const current = currentText(form, e);
    if (current === undefined) {
      return refuse(
        "text_target_unknown",
        field === "option" ? `${e.id} has no option "${e.optionValue}"` : `There is no ${e.id}`,
      );
    }
    if (current === e.value) continue;
    if (current !== e.from) {
      return {
        refusal: {
          code: "text_conflict",
          message: `The ${field} of ${e.id} changed since it was opened`,
          current,
        },
      };
    }
    if (field === "option") {
      const list = edited.get(e.id) ?? options.get(e.id)!;
      edited.set(
        e.id,
        list.map((o) => (o.value === e.optionValue ? { ...o, label: e.value } : o)),
      );
    } else if (e.id === "form") {
      if (field === "title") ops.push({ type: "set_form", title: e.value });
      else {
        const [card, key] = field.split(".") as ["welcome" | "ending", "title" | "body"];
        const draft = (cards[card] ??= {
          ...(form[card] ?? { title: card === "welcome" ? form.title : defaultEnding(form) }),
        });
        if (key === "body" && e.value === "") delete draft.body;
        else draft[key] = e.value;
      }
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
  return ops;
}

/**
 * Applies admin text patches as ONE admin Revision. Only text fields are accepted; each edit becomes an
 * `update_item` or `set_form` operation, so the engine still validates the result. Optional fields
 * (description, body, caption, card bodies) are removed when the value is empty. An edit whose text
 * already is `value` writes nothing; one whose text is no longer `from` refuses the whole request.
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
      return {
        ok: false,
        kind: "refused",
        code: "text_field_refused",
        message: `"${e.field}" is not an editable text field`,
      };
    }
  }

  const applied = await applyDraftOperations(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    ops: (locked) => textOperations(locked, input.edits),
    actor: { kind: "admin", label: input.actorLabel },
  });
  if (!applied.ok) {
    return applied.kind === "refused"
      ? { ok: false, kind: "refused", ...applied.refusal }
      : applied;
  }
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
