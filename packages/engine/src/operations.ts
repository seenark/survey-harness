import { z } from "zod";
import { compileCondition, conditionReferences } from "./conditions";
import { constraintErrors, duplicateIdErrors, zodIssues } from "./parse-form";
import { renameIdentifier, renameOptionLiteral } from "./rewrite";
import {
  defaultTheme,
  Ending,
  fileId,
  Logo,
  optionValue,
  Question,
  questionId,
  Theme,
  Welcome,
  type Form,
} from "./schema";
import { walkQuestions } from "./tree";

export const AddQuestionOperation = z.strictObject({
  type: z.literal("add_question"),
  /** A section id (`s_...`) or a question id (`q_...`, adds a child). */
  parentId: z.string(),
  /** Position among the parent's questions; appended when omitted. */
  index: z.number().int().nonnegative().optional(),
  question: Question,
});

export const UpdateQuestionOperation = z.strictObject({
  type: z.literal("update_question"),
  questionId: z.string(),
  /**
   * Fields to change (anything except `id` and `children`). A `null` value removes the field.
   * `type` may change if the result is still a valid question (null out fields the new type lacks).
   */
  patch: z.record(z.string(), z.unknown()),
});

export const MoveOperation = z.strictObject({
  type: z.literal("move"),
  questionId: z.string(),
  /** A section id or a question id (becomes a child of it). */
  newParentId: z.string(),
  /** Position among the new parent's questions (after removal); appended when omitted. */
  index: z.number().int().nonnegative().optional(),
});

export const DeleteQuestionOperation = z.strictObject({
  type: z.literal("delete_question"),
  questionId: z.string(),
  /**
   * Without `force`, deleting is refused while other Conditions read the question or its children.
   * With `force`, those Conditions are removed (the question they guarded becomes always visible,
   * or no longer conditionally required, or the option always visible).
   */
  force: z.boolean().optional(),
});

export const RenameIdOperation = z.strictObject({
  type: z.literal("rename_id"),
  from: z.string(),
  to: z.string(),
});

export const RenameOptionValueOperation = z.strictObject({
  type: z.literal("rename_option_value"),
  questionId: z.string(),
  from: z.string(),
  to: z.string(),
});

export const SetConditionOperation = z.strictObject({
  type: z.literal("set_condition"),
  questionId: z.string(),
  /** Targets this option's `show_if` instead of the question's (only `show_if` exists on options). */
  optionValue: z.string().optional(),
  field: z.enum(["show_if", "required_if"]),
  /** A CEL Condition, or null to remove it. */
  condition: z.string().min(1).nullable(),
});

export const SetThemeOperation = z.strictObject({
  type: z.literal("set_theme"),
  /** Fields to change; missing ones keep their current value (or the default theme). */
  theme: Theme.partial(),
});
export const SetLogoOperation = z.strictObject({
  type: z.literal("set_logo"),
  /** Uploaded file id, or null to remove the logo. */
  fileId: fileId.nullable(),
});
export const SetWelcomeOperation = z.strictObject({
  type: z.literal("set_welcome"),
  welcome: Welcome.nullable(),
});
export const SetEndingOperation = z.strictObject({
  type: z.literal("set_ending"),
  ending: Ending.nullable(),
});
export const SetTitleOperation = z.strictObject({
  type: z.literal("set_title"),
  title: z.string().min(1),
});

/** Add one member here (and one case in `applyOperation`) per new operation. */
export const Operation = z.discriminatedUnion("type", [
  AddQuestionOperation,
  UpdateQuestionOperation,
  MoveOperation,
  DeleteQuestionOperation,
  RenameIdOperation,
  RenameOptionValueOperation,
  SetConditionOperation,
  SetThemeOperation,
  SetLogoOperation,
  SetWelcomeOperation,
  SetEndingOperation,
  SetTitleOperation,
]);
export type Operation = z.infer<typeof Operation>;

export type OperationError = { message: string; suggested_fix: string };
export type OperationResult =
  | { ok: true; form: Form; /** What `force` changed beyond the request. */ notes?: string[] }
  | { ok: false; error: OperationError };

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
  switch (op.type) {
    case "add_question":
      return addQuestion(form, op);
    case "update_question":
      return updateQuestion(form, op);
    case "move":
      return move(form, op);
    case "delete_question":
      return deleteQuestion(form, op);
    case "rename_id":
      return renameId(form, op, ctx);
    case "rename_option_value":
      return renameOptionValue(form, op, ctx);
    case "set_condition":
      return setCondition(form, op);
    case "set_theme":
      return withForm(form, (f) => {
        f.theme = { ...(f.theme ?? defaultTheme), ...stripUndefined(op.theme) };
      });
    case "set_logo":
      return withForm(form, (f) => {
        if (op.fileId === null) delete f.logo;
        else f.logo = Logo.parse({ fileId: op.fileId });
      });
    case "set_welcome":
      return withForm(form, (f) => {
        if (op.welcome === null) delete f.welcome;
        else f.welcome = op.welcome;
      });
    case "set_ending":
      return withForm(form, (f) => {
        if (op.ending === null) delete f.ending;
        else f.ending = op.ending;
      });
    case "set_title":
      return withForm(form, (f) => {
        f.title = op.title;
      });
  }
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function withForm(form: Form, mutate: (f: Form) => void): OperationResult {
  const next = structuredClone(form);
  mutate(next);
  return { ok: true, form: next };
}

type Located = { question: Question; siblings: Question[]; parent: Question | undefined };

/** Finds a question in `form` (a clone you intend to mutate, or the original when read-only). */
function locate(form: Form, id: string): Located | undefined {
  let found: Located | undefined;
  const go = (siblings: Question[], parent: Question | undefined) => {
    for (const q of siblings) {
      if (q.id === id) found = { question: q, siblings, parent };
      if (found) return;
      if (q.children) go(q.children, q);
      if (found) return;
    }
  };
  for (const s of form.sections) {
    go(s.questions, undefined);
    if (found) break;
  }
  return found;
}

function allQuestionIds(form: Form): string[] {
  const ids: string[] = [];
  walkQuestions(form, (q) => ids.push(q.id));
  return ids;
}

function unknownQuestion(form: Form, id: string): OperationResult {
  return fail(
    `Unknown question "${id}": no question has this id`,
    `Use one of the existing question ids: ${allQuestionIds(form).join(", ") || "(the Form has no questions yet)"}`,
  );
}

function subtreeIds(q: Question): Set<string> {
  const ids = new Set<string>();
  const go = (x: Question) => {
    ids.add(x.id);
    x.children?.forEach(go);
  };
  go(q);
  return ids;
}

/** Where a Condition lives, for messages: `q_x.show_if`, `q_x.required_if`, `q_x.options[v].show_if`. */
type ConditionSlot = {
  question: Question;
  optionValue?: string;
  field: "show_if" | "required_if";
  source: string;
  describe: string;
  set: (condition: string | undefined) => void;
};

function conditionSlots(form: Form, skip?: ReadonlySet<string>): ConditionSlot[] {
  const slots: ConditionSlot[] = [];
  walkQuestions(form, (q) => {
    if (skip?.has(q.id)) return;
    for (const field of ["show_if", "required_if"] as const) {
      const source = q[field];
      if (source !== undefined) {
        slots.push({
          question: q,
          field,
          source,
          describe: `${q.id}.${field}`,
          set: (c) => {
            if (c === undefined) delete q[field];
            else q[field] = c;
          },
        });
      }
    }
    if ("options" in q) {
      for (const o of q.options) {
        if (o.show_if !== undefined) {
          slots.push({
            question: q,
            optionValue: o.value,
            field: "show_if",
            source: o.show_if,
            describe: `${q.id}.options[${o.value}].show_if`,
            set: (c) => {
              if (c === undefined) delete o.show_if;
              else o.show_if = c;
            },
          });
        }
      }
    }
  });
  return slots;
}

function addQuestion(form: Form, op: z.infer<typeof AddQuestionOperation>): OperationResult {
  const parsed = Question.safeParse(op.question);
  if (!parsed.success) {
    const issues = zodIssues(parsed.error).map((e) => `${e.path || "question"}: ${e.message}`);
    return fail(
      `Invalid question: ${issues.join("; ")}`,
      "Fix the listed fields and call add_question again.",
    );
  }
  const question = parsed.data;
  const limits = constraintErrors([{ questions: [question] }], () => "question");
  if (limits.length > 0) {
    return fail(
      `Invalid question: ${limits.map((e) => `${e.path}: ${e.message}`).join("; ")}`,
      "Fix the listed fields and call add_question again.",
    );
  }

  const taken = new Set<string>(allQuestionIds(form));
  const sectionIds = form.sections.map((s) => s.id);
  const dups = duplicateIdErrors([{ id: "s_new", questions: [question] }], () => "question", taken);
  if (dups.length > 0) {
    const first = dups[0]!;
    return fail(
      first.message,
      "Choose ids that no other question in the Form uses (see get_form for existing ids), then call add_question again.",
    );
  }

  const next = structuredClone(form);
  let siblings: Question[] | undefined = next.sections.find((s) => s.id === op.parentId)?.questions;
  if (!siblings) {
    const p = locate(next, op.parentId)?.question;
    if (p) siblings = p.children ??= [];
  }
  if (!siblings) {
    const candidates = [...sectionIds, ...taken].join(", ");
    return fail(
      `Unknown parent "${op.parentId}": no section or question has this id`,
      `Use one of the existing ids as parentId: ${candidates || "(the Form has no sections yet)"}`,
    );
  }

  const index = op.index ?? siblings.length;
  if (!Number.isInteger(index) || index < 0 || index > siblings.length) {
    return fail(
      `Index ${index} is out of range: parent "${op.parentId}" has ${siblings.length} question(s)`,
      `Use an index between 0 and ${siblings.length}, or omit index to append.`,
    );
  }
  siblings.splice(index, 0, question);
  return { ok: true, form: next };
}

function updateQuestion(form: Form, op: z.infer<typeof UpdateQuestionOperation>): OperationResult {
  const next = structuredClone(form);
  const at = locate(next, op.questionId);
  if (!at) return unknownQuestion(form, op.questionId);
  for (const key of ["id", "children"]) {
    if (key in op.patch) {
      return fail(
        `The patch may not contain "${key}"`,
        key === "id"
          ? "Use rename_id to change a question id (it also rewrites Conditions that read it)."
          : "Use add_question, move and delete_question to change nesting.",
      );
    }
  }

  const { children, ...current } = at.question as Question & { children?: Question[] };
  const merged: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(op.patch)) {
    if (v === null) delete merged[k];
    else merged[k] = v;
  }
  const parsed = Question.safeParse(merged);
  if (!parsed.success) {
    const issues = zodIssues(parsed.error).map((e) => `${e.path || "question"}: ${e.message}`);
    const typeChange = typeof op.patch.type === "string" && op.patch.type !== at.question.type;
    return fail(
      `The updated question is invalid: ${issues.join("; ")}`,
      typeChange
        ? `Changing the type to "${op.patch.type}" needs fields of that type, and fields the new type lacks must be removed by patching them to null. Fix the listed fields and call update_question again.`
        : "Fix the listed fields in the patch and call update_question again.",
    );
  }
  const replacement: Question = children ? { ...parsed.data, children } : parsed.data;
  const problems = [
    ...duplicateIdErrors(
      [{ id: "s_new", questions: [{ ...replacement, children: undefined }] }],
      () => "question",
    ),
    ...constraintErrors([{ questions: [replacement] }], () => "question"),
  ];
  if (problems.length > 0) {
    return fail(
      `The updated question is invalid: ${problems.map((e) => `${e.path}: ${e.message}`).join("; ")}`,
      "Fix the listed fields in the patch and call update_question again.",
    );
  }
  at.siblings[at.siblings.indexOf(at.question)] = replacement;
  return { ok: true, form: next };
}

function move(form: Form, op: z.infer<typeof MoveOperation>): OperationResult {
  const next = structuredClone(form);
  const at = locate(next, op.questionId);
  if (!at) return unknownQuestion(form, op.questionId);
  if (subtreeIds(at.question).has(op.newParentId)) {
    return fail(
      `Cannot move "${op.questionId}" into itself or one of its own children ("${op.newParentId}")`,
      "Choose a section or a question outside the moved question's subtree as newParentId.",
    );
  }
  let target: Question[] | undefined = next.sections.find(
    (s) => s.id === op.newParentId,
  )?.questions;
  if (!target) {
    const p = locate(next, op.newParentId)?.question;
    if (p) target = p.children ??= [];
  }
  if (!target) {
    return fail(
      `Unknown parent "${op.newParentId}": no section or question has this id`,
      `Use a section id (${form.sections.map((s) => s.id).join(", ") || "none yet"}) or a question id (${allQuestionIds(form).join(", ")}).`,
    );
  }
  at.siblings.splice(at.siblings.indexOf(at.question), 1);
  if (at.parent && at.siblings.length === 0 && at.siblings !== target) delete at.parent.children;
  const index = op.index ?? target.length;
  if (index > target.length) {
    return fail(
      `Index ${index} is out of range: "${op.newParentId}" would have ${target.length} other question(s)`,
      `Use an index between 0 and ${target.length}, or omit index to append.`,
    );
  }
  target.splice(index, 0, at.question);
  return { ok: true, form: next };
}

function deleteQuestion(form: Form, op: z.infer<typeof DeleteQuestionOperation>): OperationResult {
  const next = structuredClone(form);
  const at = locate(next, op.questionId);
  if (!at) return unknownQuestion(form, op.questionId);
  const doomed = subtreeIds(at.question);
  const readers = conditionSlots(next, doomed).filter((s) =>
    conditionReferences(s.source).some((id) => doomed.has(id)),
  );

  if (readers.length > 0 && !op.force) {
    const list = readers.map((s) => `${s.describe} ("${s.source}")`).join(", ");
    return fail(
      `Cannot delete "${op.questionId}"${doomed.size > 1 ? " (or its child questions)" : ""}: still read by Conditions: ${list}`,
      `Remove or rewrite those Conditions with set_condition first, or call delete_question with force: true to clear them.`,
    );
  }
  const notes = readers.map((s) => {
    s.set(undefined);
    return `Cleared ${s.describe} (was "${s.source}")`;
  });
  at.siblings.splice(at.siblings.indexOf(at.question), 1);
  if (at.parent && at.siblings.length === 0) delete at.parent.children;
  return notes.length > 0 ? { ok: true, form: next, notes } : { ok: true, form: next };
}

function renameId(
  form: Form,
  op: z.infer<typeof RenameIdOperation>,
  ctx: OperationContext,
): OperationResult {
  const ids = allQuestionIds(form);
  if (!ids.includes(op.from)) return unknownQuestion(form, op.from);
  const valid = questionId.safeParse(op.to);
  if (!valid.success) {
    return fail(
      `Invalid new id "${op.to}": ${valid.error.issues[0]?.message ?? "bad format"}`,
      "Choose an id like q_vehicle_type.",
    );
  }
  if (op.from === op.to) return fail(`"${op.from}" already has this id`, "Choose a different id.");
  if (ids.includes(op.to)) {
    return fail(
      `Cannot rename to "${op.to}": another question already has this id`,
      "Choose an id that no other question uses.",
    );
  }
  if (ctx.publishedIds?.questions.includes(op.from)) {
    return fail(
      `Cannot rename "${op.from}": it is part of a published version and its stored answers use this id`,
      `Keep the id. If the question changed meaning, delete it and add a new question with the id "${op.to}" instead.`,
    );
  }
  const next = structuredClone(form);
  locate(next, op.from)!.question.id = op.to;
  for (const slot of conditionSlots(next)) {
    const rewritten = renameIdentifier(slot.source, op.from, op.to);
    if (rewritten !== slot.source) slot.set(rewritten);
  }
  return { ok: true, form: next };
}

function renameOptionValue(
  form: Form,
  op: z.infer<typeof RenameOptionValueOperation>,
  ctx: OperationContext,
): OperationResult {
  const at = locate(form, op.questionId);
  if (!at) return unknownQuestion(form, op.questionId);
  const q = at.question;
  if (!("options" in q)) {
    return fail(
      `Question "${op.questionId}" is a ${q.type} question and has no options`,
      "Only single_choice, multi_choice, dropdown and ranking questions have option values.",
    );
  }
  const values = q.options.map((o) => o.value);
  if (!values.includes(op.from)) {
    return fail(
      `Question "${op.questionId}" has no option "${op.from}"`,
      `Use one of: ${values.join(", ")}`,
    );
  }
  const valid = optionValue.safeParse(op.to);
  if (!valid.success) {
    return fail(
      `Invalid new option value "${op.to}": ${valid.error.issues[0]?.message ?? "bad format"}`,
      "Use lowercase snake_case such as ev_tesla.",
    );
  }
  if (op.from === op.to)
    return fail(`The option is already "${op.to}"`, "Choose a different value.");
  if (values.includes(op.to)) {
    return fail(
      `Cannot rename to "${op.to}": question "${op.questionId}" already has an option with this value`,
      "Choose a value no other option of this question uses.",
    );
  }
  if (ctx.publishedIds?.options[op.questionId]?.includes(op.from)) {
    return fail(
      `Cannot rename option "${op.from}" of "${op.questionId}": it is part of a published version and stored answers use this value`,
      `Keep the value and change its label with update_question instead, or add a new option "${op.to}".`,
    );
  }
  const next = structuredClone(form);
  const nq = locate(next, op.questionId)!.question;
  if ("options" in nq) {
    for (const o of nq.options) if (o.value === op.from) o.value = op.to;
  }
  for (const slot of conditionSlots(next)) {
    const rewritten = renameOptionLiteral(slot.source, op.questionId, op.from, op.to);
    if (rewritten !== slot.source) slot.set(rewritten);
  }
  return { ok: true, form: next };
}

function setCondition(form: Form, op: z.infer<typeof SetConditionOperation>): OperationResult {
  const next = structuredClone(form);
  const at = locate(next, op.questionId);
  if (!at) return unknownQuestion(form, op.questionId);
  const q = at.question;

  if (op.condition !== null) {
    const compiled = compileCondition(op.condition);
    if (!compiled.ok) {
      const { message, line, column } = compiled.error;
      return fail(
        `Condition does not parse${line ? ` (line ${line}, column ${column})` : ""}: ${message}`,
        "Write a CEL expression such as q_rating <= 2, 'yes' == q_has_car or 'x' in q_multi.",
      );
    }
    const known = allQuestionIds(next);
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
    if (!("options" in q)) {
      return fail(
        `Question "${op.questionId}" has no options`,
        "Omit optionValue to set a Condition on the question itself.",
      );
    }
    const o = q.options.find((x) => x.value === op.optionValue);
    if (!o) {
      return fail(
        `Question "${op.questionId}" has no option "${op.optionValue}"`,
        `Use one of: ${q.options.map((x) => x.value).join(", ")}`,
      );
    }
    if (op.condition === null) delete o.show_if;
    else o.show_if = op.condition;
  } else if (op.condition === null) {
    delete q[op.field];
  } else {
    q[op.field] = op.condition;
  }
  return { ok: true, form: next };
}
