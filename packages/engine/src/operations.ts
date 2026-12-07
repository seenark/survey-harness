import { z } from "zod";
import { duplicateIdErrors, zodIssues } from "./parse-form";
import { Question, type Form } from "./schema";
import { walkQuestions } from "./tree";

export const AddQuestionOperation = z.strictObject({
  type: z.literal("add_question"),
  /** A section id (`s_...`) or a question id (`q_...`, adds a child). */
  parentId: z.string(),
  /** Position among the parent's questions; appended when omitted. */
  index: z.number().int().nonnegative().optional(),
  question: Question,
});

/** Add one member here (and one case in `applyOperation`) per new operation. */
export const Operation = z.discriminatedUnion("type", [AddQuestionOperation]);
export type Operation = z.infer<typeof Operation>;

export type OperationError = { message: string; suggested_fix: string };
export type OperationResult = { ok: true; form: Form } | { ok: false; error: OperationError };

const fail = (message: string, suggested_fix: string): OperationResult => ({
  ok: false,
  error: { message, suggested_fix },
});

/** Applies one authoring operation. Pure: returns a new Form and leaves `form` untouched. */
export function applyOperation(form: Form, op: Operation): OperationResult {
  switch (op.type) {
    case "add_question":
      return addQuestion(form, op);
  }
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

  const taken = new Set<string>();
  const sectionIds: string[] = [];
  for (const s of form.sections) sectionIds.push(s.id);
  walkQuestions(form, (q) => taken.add(q.id));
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
    let parent: Question | undefined;
    walkQuestions(next, (q) => {
      if (q.id === op.parentId) parent = q;
    });
    const p = parent as Question | undefined;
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
