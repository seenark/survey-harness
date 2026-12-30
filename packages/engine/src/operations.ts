import { z } from "zod";
import { compileCondition, compileRule } from "./conditions";
import {
  constraintErrors,
  duplicateIdErrors,
  nestingError,
  zodIssues,
  type FormError,
} from "./parse-form";
import { renameIdentifier, renameOptionLiteral } from "./rewrite";
import {
  Cover,
  defaultTheme,
  Ending,
  formLanguages,
  formLayouts,
  idSchemaByPrefix,
  isQuestion,
  Item,
  Logo,
  optionValue,
  Section,
  Theme,
  validationRule,
  Welcome,
  type Form,
  type Question,
} from "./schema";
import { childSlots, walkItems, walkQuestions } from "./tree";

export const AddItemOperation = z.strictObject({
  type: z.literal("add_item"),
  /**
   * Where to add: a section id, a group id, a question id (adds a child question) or a row id (needs `column`).
   * Omit it to add a whole Section.
   */
  parentId: z.string().optional(),
  /** Row cell column, 0-based. One past the last column starts a new column. */
  column: z.number().int().nonnegative().optional(),
  /** Position among the parent's items; appended when omitted. */
  index: z.number().int().nonnegative().optional(),
  /** A Section only when `parentId` is omitted. */
  item: z.union([Item, Section]),
});

export const UpdateItemOperation = z.strictObject({
  type: z.literal("update_item"),
  /** A section or item id. */
  id: z.string(),
  /**
   * Fields to change (anything except `id` and the nested `children`, `items`, `columns`). A `null` value removes the field.
   * A question's `type` may change to another question type if the result is still valid (null out fields the new type lacks).
   */
  patch: z.record(z.string(), z.unknown()),
});

export const MoveItemOperation = z.strictObject({
  type: z.literal("move_item"),
  id: z.string(),
  /** A section, group, question (becomes a child) or row id. Omit to reorder a Section. */
  newParentId: z.string().optional(),
  column: z.number().int().nonnegative().optional(),
  /** Position among the new parent's items (after removal); appended when omitted. */
  index: z.number().int().nonnegative().optional(),
});

export const DeleteItemOperation = z.strictObject({
  type: z.literal("delete_item"),
  /** A section or item id; its contents go with it. */
  id: z.string(),
  /**
   * Without `force`, deleting is refused while other Conditions or Validation rules read a question being
   * deleted. With `force`, those Conditions are removed (what they guarded becomes always visible,
   * or no longer conditionally required, or the option always visible), and so are those rules.
   */
  force: z.boolean().optional(),
});

export const RenameIdOperation = z.strictObject({
  type: z.literal("rename_id"),
  from: z.string(),
  to: z.string(),
  /** Set to rename an option value (`from` and `to`) of this question instead of an id. */
  questionId: z.string().optional(),
});

export const SetConditionOperation = z.strictObject({
  type: z.literal("set_condition"),
  /** A section, item or question id. */
  id: z.string(),
  /** Targets this option's `show_if` of question `id` instead of the question's (only `show_if` exists on options). */
  optionValue: z.string().optional(),
  /** `required_if` exists on questions only. */
  field: z.enum(["show_if", "required_if"]),
  /** A CEL Condition, or null to remove it. */
  condition: z.string().min(1).nullable(),
});

export const SetValidationsOperation = z.strictObject({
  type: z.literal("set_validations"),
  questionId: z.string(),
  /** The rules, or null to remove them. */
  validations: z.array(validationRule).nullable(),
});

export const SetFormOperation = z.strictObject({
  type: z.literal("set_form"),
  /** Fields to change; absent ones keep their value and `null` removes the field. A `theme` merges into the current theme. */
  title: z.string().min(1).optional(),
  language: z.enum(formLanguages).nullable().optional(),
  layout: z.enum(formLayouts).nullable().optional(),
  theme: Theme.partial().nullable().optional(),
  logo: Logo.nullable().optional(),
  cover: Cover.nullable().optional(),
  welcome: Welcome.nullable().optional(),
  ending: Ending.nullable().optional(),
});

/** Add one member here (and one case in `applyOperation`) per new operation. */
export const Operation = z.discriminatedUnion("type", [
  AddItemOperation,
  UpdateItemOperation,
  MoveItemOperation,
  DeleteItemOperation,
  RenameIdOperation,
  SetConditionOperation,
  SetValidationsOperation,
  SetFormOperation,
]);
export type Operation = z.infer<typeof Operation>;

export type OperationError = { message: string; suggested_fix: string };
export type OperationResult =
  | { ok: true; form: Form; /** What `force` changed beyond the request. */ notes?: string[] }
  | { ok: false; error: OperationError };
/** A batch either applies completely or not at all; on failure `index` is the failing operation. */
export type BatchResult =
  | { ok: true; form: Form; notes?: string[] }
  | { ok: false; index: number; error: OperationError };

/** Ids that a published version already used. They can no longer be renamed. */
export type PublishedIds = { questions: string[]; options: Record<string, string[]> };
export type OperationContext = { publishedIds?: PublishedIds };

/** Every question id and option value used by any of `versions`. */
export function publishedIdsOf(versions: readonly Form[]): PublishedIds {
  const questions = new Set<string>();
  const options: Record<string, Set<string>> = {};
  for (const v of versions) {
    walkQuestions(v, (q) => {
      questions.add(q.id);
      if ("options" in q) {
        const set = (options[q.id] ??= new Set());
        for (const o of q.options) set.add(o.value);
      }
    });
  }
  return {
    questions: [...questions],
    options: Object.fromEntries(Object.entries(options).map(([k, v]) => [k, [...v]])),
  };
}

const fail = (message: string, suggested_fix: string): OperationResult => ({
  ok: false,
  error: { message, suggested_fix },
});

/** Applies one authoring operation. Pure: returns a new Form and leaves `form` untouched. */
export function applyOperation(
  form: Form,
  op: Operation,
  ctx: OperationContext = {},
): OperationResult {
  const result = dispatch(form, op, ctx);
  if (!result.ok || !["add_item", "update_item", "set_form"].includes(op.type)) return result;
  // Only what this edit sets is refused: a stored Form that already has such a text stays editable.
  const before = refusedTexts(form);
  for (const [key, error] of refusedTexts(result.form)) {
    if (!before.has(key)) return { ok: false, error };
  }
  return result;
}

function dispatch(form: Form, op: Operation, ctx: OperationContext): OperationResult {
  switch (op.type) {
    case "add_item":
      return addItem(form, op);
    case "update_item":
      return updateItem(form, op);
    case "move_item":
      return moveItem(form, op);
    case "delete_item":
      return deleteItem(form, op);
    case "rename_id":
      return op.questionId === undefined
        ? renameId(form, op, ctx)
        : renameOptionValue(form, op, ctx);
    case "set_condition":
      return setCondition(form, op);
    case "set_validations":
      return setValidations(form, op);
    case "set_form":
      return setForm(form, op);
  }
}

const RESERVED = "__proto__";

/** Every blank title or label and every reserved value in `form`, keyed by where it is and what it says. */
function refusedTexts(form: Form): Map<string, OperationError> {
  const found = new Map<string, OperationError>();
  const text = (target: string, value: string | undefined) => {
    if (value === undefined || value.trim() !== "") return;
    found.set(`${target}\0${value}`, {
      message: `The ${target} is empty`,
      suggested_fix: "Give it a text that is not only spaces.",
    });
  };
  text("title of the Form", form.title);
  text("title of the welcome card", form.welcome?.title);
  text("title of the ending card", form.ending?.title);
  for (const s of form.sections) text(`title of ${s.id}`, s.title);
  walkItems(form, (item) => {
    if ("title" in item) text(`title of ${item.id}`, item.title);
    if (item.type === "consent") text(`label of ${item.id}`, item.label);
    const lists =
      item.type === "matrix"
        ? ([
            ["matrix row", item.rows],
            ["matrix column", item.columns],
          ] as const)
        : "options" in item
          ? ([["option", item.options]] as const)
          : [];
    for (const [kind, entries] of lists) {
      for (const { value, label } of entries) {
        const target = `${kind} "${value}" of ${item.id}`;
        text(`label of ${target}`, label);
        if (value === RESERVED) {
          found.set(target, {
            message: `The ${target} uses the reserved value "${RESERVED}"`,
            suggested_fix: "Use lowercase snake_case such as ev_tesla.",
          });
        }
      }
    }
  });
  return found;
}

/** Applies `ops` in order as one unit: if any fails, nothing is applied and the failing index is returned. */
export function applyOperations(
  form: Form,
  ops: readonly Operation[],
  ctx: OperationContext = {},
): BatchResult {
  let current = form;
  const notes: string[] = [];
  for (const [index, op] of ops.entries()) {
    const r = applyOperation(current, op, ctx);
    if (!r.ok) return { ok: false, index, error: r.error };
    current = r.form;
    notes.push(...(r.notes ?? []));
  }
  return notes.length > 0 ? { ok: true, form: current, notes } : { ok: true, form: current };
}

function setForm(form: Form, op: z.infer<typeof SetFormOperation>): OperationResult {
  const next = structuredClone(form) as Form & Record<string, unknown>;
  const { type: _type, theme, ...rest } = op;
  for (const [key, value] of Object.entries(rest)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  if (theme === null) delete next.theme;
  else if (theme !== undefined)
    next.theme = Theme.parse({ ...defaultTheme, ...next.theme, ...stripUndefined(theme) });
  return { ok: true, form: next };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

type Located = {
  item: Item;
  /** The list holding the item (section items, group items, children, a row column). */
  siblings: Item[];
  parent: Item | undefined;
};

/** Finds an item in `form` (a clone you intend to mutate, or the original when read-only). */
function locate(form: Form, id: string): Located | undefined {
  const go = (siblings: Item[], parent: Item | undefined): Located | undefined => {
    for (const item of siblings) {
      if (item.id === id) return { item, siblings, parent };
      for (const slot of childSlots(item)) {
        const found = go(slot.items, item);
        if (found) return found;
      }
    }
    return undefined;
  };
  for (const s of form.sections) {
    const found = go(s.items, undefined);
    if (found) return found;
  }
  return undefined;
}

function allIds(form: Form): string[] {
  const ids = form.sections.map((s) => s.id);
  walkItems(form, (item) => ids.push(item.id));
  return ids;
}

function unknownId(form: Form, id: string, what = "id"): OperationResult {
  return fail(
    `Unknown ${what} "${id}": no section or item has this id`,
    `Use one of the existing ids: ${allIds(form).join(", ") || "(the Form is empty)"}`,
  );
}

function unknownQuestion(form: Form, id: string): OperationResult {
  const ids: string[] = [];
  walkQuestions(form, (q) => ids.push(q.id));
  return fail(
    `Unknown question "${id}": no question has this id`,
    `Use one of the existing question ids: ${ids.join(", ") || "(the Form has no questions yet)"}`,
  );
}

/** Ids of an item and everything inside it. */
function subtreeIds(item: Item | Section): Set<string> {
  const ids = new Set<string>();
  const go = (x: Item) => {
    ids.add(x.id);
    for (const slot of childSlots(x)) slot.items.forEach(go);
  };
  ids.add(item.id);
  if ("items" in item && !("type" in item)) item.items.forEach(go);
  else go(item as Item);
  return ids;
}

const structureProblems = (form: Form): FormError[] => {
  const nested = nestingError(form);
  if (nested) return [nested];
  return [...duplicateIdErrors(form.sections), ...constraintErrors(form.sections)];
};

const describeProblems = (problems: FormError[]) =>
  problems.map((e) => `${e.path}: ${e.message}`).join("; ");

/** Where a Condition or Validation rule lives, for messages: `q_x.show_if`, `q_x.validations[0].rule`. */
type ExpressionSlot = {
  describe: string;
  source: string;
  isRule: boolean;
  /** `undefined` removes the Condition or the whole rule. */
  set: (source: string | undefined) => void;
};

/** Every Condition and Validation rule of the Form, outside the sections and items in `skip`. */
function expressionSlots(form: Form, skip?: ReadonlySet<string>): ExpressionSlot[] {
  const slots: ExpressionSlot[] = [];
  const add = (describe: string, source: string | undefined, set: ExpressionSlot["set"]) => {
    if (source !== undefined) slots.push({ describe, source, isRule: false, set });
  };
  for (const s of form.sections) {
    if (skip?.has(s.id)) continue;
    add(`${s.id}.show_if`, s.show_if, (c) =>
      c === undefined ? delete s.show_if : (s.show_if = c),
    );
  }
  walkItems(form, (item) => {
    if (skip?.has(item.id)) return;
    add(`${item.id}.show_if`, item.show_if, (c) =>
      c === undefined ? delete item.show_if : (item.show_if = c),
    );
    if (!isQuestion(item)) return;
    add(`${item.id}.required_if`, item.required_if, (c) =>
      c === undefined ? delete item.required_if : (item.required_if = c),
    );
    if ("options" in item) {
      for (const o of item.options) {
        add(`${item.id}.options[${o.value}].show_if`, o.show_if, (c) =>
          c === undefined ? delete o.show_if : (o.show_if = c),
        );
      }
    }
    item.validations?.forEach((v, i) => {
      slots.push({
        describe: `${item.id}.validations[${i}].rule`,
        source: v.rule,
        isRule: true,
        set: (c) => {
          if (c !== undefined) {
            v.rule = c;
            return;
          }
          item.validations = item.validations?.filter((x) => x !== v);
          if (item.validations?.length === 0) delete item.validations;
        },
      });
    });
  });
  return slots;
}

function readsOf({ source, isRule }: ExpressionSlot): readonly string[] {
  const r = isRule ? compileRule(source) : compileCondition(source);
  return r.ok ? r.condition.references : [];
}

/** Why `item` may not sit under a parent of kind `parent`, or undefined when it may. */
function placementError(item: Item, parent: Item | undefined): string | undefined {
  if (parent && isQuestion(parent) && !isQuestion(item)) {
    return `Only questions can be children of a question; "${item.id}" is a ${item.type}. Put it in a section, group or row instead.`;
  }
  if (parent?.type === "row" && (item.type === "group" || item.type === "row")) {
    return `A row cell holds a question, text block or image, not a ${item.type}`;
  }
  if (parent && (parent.type === "text_block" || parent.type === "image")) {
    return `A ${parent.type} cannot contain items`;
  }
  return undefined;
}

type Container = { items: Item[]; parent: Item | undefined; label: string };

/** The list inside `parentId` that items go into. Mutates `form` (a clone) to create an empty children list or column. */
function containerOf(
  form: Form,
  parentId: string,
  column: number | undefined,
): Container | OperationResult {
  const section = form.sections.find((s) => s.id === parentId);
  if (section) return { items: section.items, parent: undefined, label: parentId };
  const at = locate(form, parentId);
  if (!at) {
    return fail(
      `Unknown parent "${parentId}": no section, group, row or question has this id`,
      `Use one of the existing ids as parent: ${allIds(form).join(", ") || "(the Form has no sections yet)"}`,
    );
  }
  const p = at.item;
  switch (p.type) {
    case "group":
      return { items: p.items, parent: p, label: parentId };
    case "row": {
      if (column === undefined || column > p.columns.length) {
        return fail(
          `Row "${parentId}" has ${p.columns.length} column(s): give column between 0 and ${p.columns.length} (the last starts a new column)`,
          "Set column to the 0-based column to put the item in.",
        );
      }
      if (column === p.columns.length) p.columns.push([]);
      return { items: p.columns[column]!, parent: p, label: `${parentId} column ${column}` };
    }
    case "text_block":
    case "image":
      return {
        items: [],
        parent: p,
        label: parentId,
      };
    default:
      return { items: (p.children ??= []), parent: p, label: parentId };
  }
}

const isFailure = (c: Container | OperationResult): c is OperationResult => "ok" in c;

function insertAt(
  c: Container,
  index: number | undefined,
  item: Item,
  what: string,
): OperationResult | undefined {
  const problem = placementError(item, c.parent);
  if (problem) return fail(problem, "Choose a parent that can hold this kind of item.");
  const at = index ?? c.items.length;
  if (at > c.items.length) {
    return fail(
      `Index ${at} is out of range: "${c.label}" has ${c.items.length} item(s)${what}`,
      `Use an index between 0 and ${c.items.length}, or omit index to append.`,
    );
  }
  c.items.splice(at, 0, item);
  return undefined;
}

function addItem(form: Form, op: z.infer<typeof AddItemOperation>): OperationResult {
  const isSection = !("type" in op.item);
  // Before the recursive schema, which a very deep item would overflow.
  const nested = nestingError(op.item);
  if (nested) return fail(`Invalid item: ${nested.message}`, "Add a shallower item.");
  const parsed = isSection ? Section.safeParse(op.item) : Item.safeParse(op.item);
  if (!parsed.success) {
    const issues = zodIssues(parsed.error).map((e) => `${e.path || "item"}: ${e.message}`);
    return fail(
      `Invalid item: ${issues.join("; ")}`,
      "Fix the listed fields and call add_item again.",
    );
  }
  const next = structuredClone(form);
  if (isSection || op.parentId === undefined) {
    if (!isSection || op.parentId !== undefined) {
      return fail(
        isSection
          ? "A section cannot be added inside another item"
          : "An item needs a parentId (a section, group, row or question)",
        isSection
          ? "Omit parentId to add a section."
          : `Use a section id: ${form.sections.map((s) => s.id).join(", ") || "(none yet)"}`,
      );
    }
    const at = op.index ?? next.sections.length;
    if (at > next.sections.length) {
      return fail(
        `Index ${at} is out of range: the Form has ${next.sections.length} section(s)`,
        `Use an index between 0 and ${next.sections.length}, or omit index to append.`,
      );
    }
    next.sections.splice(at, 0, parsed.data as Section);
  } else {
    const c = containerOf(next, op.parentId, op.column);
    if (isFailure(c)) return c;
    const failed = insertAt(c, op.index, parsed.data as Item, "");
    if (failed) return failed;
  }
  const problems = structureProblems(next);
  if (problems.length > 0) {
    return fail(
      `Invalid item: ${describeProblems(problems)}`,
      "Choose ids that no other section or item in the Form uses (see get_form for existing ids), keep groups at most 5 deep, then call add_item again.",
    );
  }
  return { ok: true, form: next };
}

const STRUCTURE_KEYS = ["id", "children", "items", "columns"] as const;

function updateItem(form: Form, op: z.infer<typeof UpdateItemOperation>): OperationResult {
  const next = structuredClone(form);
  for (const key of STRUCTURE_KEYS) {
    if (key in op.patch) {
      return fail(
        `The patch may not contain "${key}"`,
        key === "id"
          ? "Use rename_id to change an id (it also rewrites Conditions and Validation rules that read it)."
          : "Use add_item, move_item and delete_item to change nesting.",
      );
    }
  }
  const apply = (current: Record<string, unknown>) => {
    const merged: Record<string, unknown> = { ...current };
    for (const [k, v] of Object.entries(op.patch)) {
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
    return merged;
  };

  const sectionIndex = next.sections.findIndex((s) => s.id === op.id);
  if (sectionIndex >= 0) {
    const { items, ...current } = next.sections[sectionIndex]!;
    const parsed = Section.safeParse({ ...apply(current), items: [] });
    if (!parsed.success) return invalidUpdate(parsed.error, undefined);
    next.sections[sectionIndex] = { ...parsed.data, items };
  } else {
    const at = locate(next, op.id);
    if (!at) return unknownId(form, op.id);
    const { children, items, columns, ...current } = at.item as Item & {
      children?: Question[];
      items?: Item[];
      columns?: unknown[][];
    };
    const newType = op.patch.type;
    if (typeof newType === "string" && newType !== at.item.type) {
      const itemTypeIsQuestion = isQuestion(at.item);
      if (!itemTypeIsQuestion || !isQuestion({ type: newType })) {
        return fail(
          `The type of ${at.item.type} "${op.id}" cannot change to "${newType}": only a question can change into another question type`,
          "Delete it and add a new item of the other type instead.",
        );
      }
    }
    const merged = apply(current);
    if (at.item.type === "group") merged.items = [];
    if (at.item.type === "row") merged.columns = [];
    const parsed = Item.safeParse(merged);
    if (!parsed.success) return invalidUpdate(parsed.error, newType as string | undefined);
    const replacement = { ...parsed.data } as Record<string, unknown>;
    if (children) replacement.children = children;
    if (items) replacement.items = items;
    if (columns) replacement.columns = columns;
    at.siblings[at.siblings.indexOf(at.item)] = replacement as Item;
  }
  const problems = structureProblems(next);
  if (problems.length > 0) {
    return fail(
      `The updated item is invalid: ${describeProblems(problems)}`,
      "Fix the listed fields in the patch and call update_item again.",
    );
  }
  return { ok: true, form: next };
}

function invalidUpdate(error: z.ZodError, newType: string | undefined): OperationResult {
  const issues = zodIssues(error).map((e) => `${e.path || "item"}: ${e.message}`);
  return fail(
    `The updated item is invalid: ${issues.join("; ")}`,
    newType
      ? `Changing the type to "${newType}" needs fields of that type, and fields the new type lacks must be removed by patching them to null. Fix the listed fields and call update_item again.`
      : "Fix the listed fields in the patch and call update_item again.",
  );
}

function moveItem(form: Form, op: z.infer<typeof MoveItemOperation>): OperationResult {
  const next = structuredClone(form);
  const sectionIndex = next.sections.findIndex((s) => s.id === op.id);
  if (sectionIndex >= 0) {
    if (op.newParentId !== undefined) {
      return fail(
        `Section "${op.id}" cannot move into "${op.newParentId}"`,
        "Omit newParentId to reorder a section; use index for the new position.",
      );
    }
    const [section] = next.sections.splice(sectionIndex, 1);
    const at = op.index ?? next.sections.length;
    if (at > next.sections.length) {
      return fail(
        `Index ${at} is out of range: the Form would have ${next.sections.length} other section(s)`,
        `Use an index between 0 and ${next.sections.length}, or omit index to append.`,
      );
    }
    next.sections.splice(at, 0, section!);
    return { ok: true, form: next };
  }

  const at = locate(next, op.id);
  if (!at) return unknownId(form, op.id);
  if (op.newParentId === undefined) {
    return fail(
      `"${op.id}" is not a section, so newParentId is required`,
      `Use a section, group, row or question id as newParentId.`,
    );
  }
  if (subtreeIds(at.item).has(op.newParentId)) {
    return fail(
      `Cannot move "${op.id}" into itself or one of its own contents ("${op.newParentId}")`,
      "Choose a parent outside the moved item.",
    );
  }
  at.siblings.splice(at.siblings.indexOf(at.item), 1);
  if (at.parent && isQuestion(at.parent) && at.siblings.length === 0) delete at.parent.children;
  const c = containerOf(next, op.newParentId, op.column);
  if (isFailure(c)) return c;
  const failed = insertAt(c, op.index, at.item, " (after removal)");
  if (failed) return failed;
  const problems = structureProblems(next);
  if (problems.length > 0) {
    return fail(
      `Cannot move "${op.id}": ${describeProblems(problems)}`,
      "Choose a shallower parent.",
    );
  }
  return { ok: true, form: next };
}

function deleteItem(form: Form, op: z.infer<typeof DeleteItemOperation>): OperationResult {
  const next = structuredClone(form);
  const sectionIndex = next.sections.findIndex((s) => s.id === op.id);
  const at = sectionIndex >= 0 ? undefined : locate(next, op.id);
  if (sectionIndex < 0 && !at) return unknownId(form, op.id);

  const doomed = subtreeIds(sectionIndex >= 0 ? next.sections[sectionIndex]! : at!.item);
  const doomedQuestions = new Set<string>();
  walkQuestions(next, (q) => {
    if (doomed.has(q.id)) doomedQuestions.add(q.id);
  });
  const readers = expressionSlots(next, doomed).filter((s) =>
    readsOf(s).some((id) => doomedQuestions.has(id)),
  );

  if (readers.length > 0 && !op.force) {
    const list = readers.map((s) => `${s.describe} ("${s.source}")`).join(", ");
    const rules = readers.filter((s) => s.isRule).length;
    const [what, how] =
      rules === 0
        ? ["Conditions", "set_condition"]
        : rules === readers.length
          ? ["Validation rules", "set_validations"]
          : ["Conditions and Validation rules", "set_condition and set_validations"];
    return fail(
      `Cannot delete "${op.id}"${doomedQuestions.size > 1 || !doomedQuestions.has(op.id) ? " (or the questions inside it)" : ""}: still read by ${what}: ${list}`,
      `Remove or rewrite those ${what} with ${how} first, or call delete_item with force: true to clear them.`,
    );
  }
  const notes = readers.map((s) => {
    s.set(undefined);
    return `Cleared ${s.describe} (was "${s.source}")`;
  });
  if (at) {
    at.siblings.splice(at.siblings.indexOf(at.item), 1);
    if (at.parent && isQuestion(at.parent) && at.siblings.length === 0) delete at.parent.children;
  } else {
    next.sections.splice(sectionIndex, 1);
  }
  return notes.length > 0 ? { ok: true, form: next, notes } : { ok: true, form: next };
}

function renameId(
  form: Form,
  op: z.infer<typeof RenameIdOperation>,
  ctx: OperationContext,
): OperationResult {
  const ids = allIds(form);
  if (!ids.includes(op.from)) return unknownId(form, op.from);
  const schema = idSchemaByPrefix[op.from.slice(0, op.from.indexOf("_"))];
  const valid = schema?.safeParse(op.to);
  if (valid && !valid.success) {
    return fail(
      `Invalid new id "${op.to}": ${valid.error.issues[0]?.message ?? "bad format"}`,
      `Keep the prefix of "${op.from}" and use lowercase letters, digits and underscores, e.g. ${op.from.slice(0, op.from.indexOf("_") + 1)}vehicle_type.`,
    );
  }
  if (op.from === op.to) return fail(`"${op.from}" already has this id`, "Choose a different id.");
  if (ids.includes(op.to)) {
    return fail(
      `Cannot rename to "${op.to}": another section or item already has this id`,
      "Choose an id that nothing else uses.",
    );
  }
  if (ctx.publishedIds?.questions.includes(op.from)) {
    return fail(
      `Cannot rename "${op.from}": it is part of a published version and its stored answers use this id`,
      `Keep the id. If the question changed meaning, delete it and add a new question with the id "${op.to}" instead.`,
    );
  }
  const next = structuredClone(form);
  const section = next.sections.find((s) => s.id === op.from);
  if (section) section.id = op.to;
  else locate(next, op.from)!.item.id = op.to;
  for (const slot of expressionSlots(next)) {
    const rewritten = renameIdentifier(slot.source, op.from, op.to);
    if (rewritten !== slot.source) slot.set(rewritten);
  }
  return { ok: true, form: next };
}

function renameOptionValue(
  form: Form,
  op: z.infer<typeof RenameIdOperation>,
  ctx: OperationContext,
): OperationResult {
  const questionId = op.questionId!;
  const at = locate(form, questionId);
  if (!at || !isQuestion(at.item)) return unknownQuestion(form, questionId);
  const q = at.item;
  if (!("options" in q)) {
    return fail(
      `Question "${questionId}" is a ${q.type} question and has no options`,
      "Only single_choice, multi_choice, dropdown and ranking questions have option values.",
    );
  }
  const values = q.options.map((o) => o.value);
  if (!values.includes(op.from)) {
    return fail(
      `Question "${questionId}" has no option "${op.from}"`,
      `Use one of: ${values.join(", ")}`,
    );
  }
  const valid = optionValue.safeParse(op.to);
  if (!valid.success || op.to === RESERVED) {
    return fail(
      `Invalid new option value "${op.to}": ${valid.error?.issues[0]?.message ?? "this name is reserved"}`,
      "Use lowercase snake_case such as ev_tesla.",
    );
  }
  if (op.from === op.to)
    return fail(`The option is already "${op.to}"`, "Choose a different value.");
  if (values.includes(op.to)) {
    return fail(
      `Cannot rename to "${op.to}": question "${questionId}" already has an option with this value`,
      "Choose a value no other option of this question uses.",
    );
  }
  if (ctx.publishedIds?.options[questionId]?.includes(op.from)) {
    return fail(
      `Cannot rename option "${op.from}" of "${questionId}": it is part of a published version and stored answers use this value`,
      `Keep the value and change its label with update_item instead, or add a new option "${op.to}".`,
    );
  }
  const next = structuredClone(form);
  const nq = locate(next, questionId)!.item as Question;
  if ("options" in nq) {
    for (const o of nq.options) if (o.value === op.from) o.value = op.to;
  }
  for (const slot of expressionSlots(next)) {
    const rewritten = renameOptionLiteral(slot.source, questionId, op.from, op.to);
    if (rewritten !== slot.source) slot.set(rewritten);
  }
  return { ok: true, form: next };
}

function setCondition(form: Form, op: z.infer<typeof SetConditionOperation>): OperationResult {
  const next = structuredClone(form);
  const section = next.sections.find((s) => s.id === op.id);
  const at = section ? undefined : locate(next, op.id);
  if (!section && !at) return unknownId(form, op.id);
  const target: { show_if?: string; required_if?: string } = section ?? (at!.item as never);
  const question = at && isQuestion(at.item) ? at.item : undefined;

  if (op.condition !== null) {
    const compiled = compileCondition(op.condition);
    if (!compiled.ok) {
      const { message, line, column } = compiled.error;
      return fail(
        `Condition does not parse${line ? ` (line ${line}, column ${column})` : ""}: ${message}`,
        "Write a CEL expression such as q_rating <= 2, 'yes' == q_has_car or 'x' in q_multi.",
      );
    }
    const known: string[] = [];
    walkQuestions(next, (q) => known.push(q.id));
    const unknown = compiled.condition.references.filter((id) => !known.includes(id));
    if (unknown.length > 0) {
      return fail(
        `Condition reads unknown question(s): ${unknown.join(", ")}`,
        `Use existing question ids: ${known.join(", ")}`,
      );
    }
  }

  if (op.optionValue !== undefined) {
    if (op.field !== "show_if") {
      return fail(
        "Options only have show_if, not required_if",
        'Set field to "show_if" when optionValue is given.',
      );
    }
    if (!question || !("options" in question)) {
      return fail(
        `"${op.id}" is not a question with options`,
        "Omit optionValue to set a Condition on the item itself.",
      );
    }
    const o = question.options.find((x) => x.value === op.optionValue);
    if (!o) {
      return fail(
        `Question "${op.id}" has no option "${op.optionValue}"`,
        `Use one of: ${question.options.map((x) => x.value).join(", ")}`,
      );
    }
    if (op.condition === null) delete o.show_if;
    else o.show_if = op.condition;
  } else {
    if (op.field === "required_if" && !question) {
      return fail(
        `"${op.id}" is not a question, so it has no required_if`,
        'Use field "show_if", or target a question.',
      );
    }
    if (op.condition === null) delete target[op.field];
    else target[op.field] = op.condition;
  }
  return { ok: true, form: next };
}

function setValidations(form: Form, op: z.infer<typeof SetValidationsOperation>): OperationResult {
  const next = structuredClone(form);
  const at = locate(next, op.questionId);
  if (!at || !isQuestion(at.item)) return unknownQuestion(form, op.questionId);
  if (op.validations === null || op.validations.length === 0) delete at.item.validations;
  else at.item.validations = op.validations;
  return { ok: true, form: next };
}
