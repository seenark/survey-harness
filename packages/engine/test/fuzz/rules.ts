import { expect } from "bun:test";
import {
  applyOperation,
  applyOperations,
  cleanSubmission,
  parseForm,
  publishedIdsOf,
  renameAnswers,
  simulate,
  validate,
  walkQuestions,
  type Answers,
  type Form,
  type Operation,
  type OperationContext,
  type Rename,
  type Simulation,
} from "../../src/index";

/** No function may throw on an accepted Form. */
function exercise(form: Form, answers: Answers): void {
  validate(form);
  simulate(form, answers);
  cleanSubmission(form, answers);
}

/** Rule 1: an accepted edit still reads as a Form; a refused one changes nothing, its input included. */
export function checkEdits(
  form: Form,
  ops: readonly Operation[],
  published: boolean,
  answers: Answers,
): void {
  const ctx: OperationContext = published ? { publishedIds: publishedIdsOf([form]) } : {};
  const accepted = (next: Form) => {
    const parsed = parseForm(next);
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
  };

  const original = structuredClone(form);
  const batch = applyOperations(form, ops, ctx);
  expect(Bun.deepEquals(form, original, true)).toBe(true);
  if (batch.ok) accepted(batch.form);

  // One at a time too: a batch stops at its first refusal, which would leave later operations untried.
  let current = form;
  for (const op of ops) {
    const copy = structuredClone(current);
    const result = applyOperation(current, op, ctx);
    expect(Bun.deepEquals(current, copy, true)).toBe(true);
    if (!result.ok) continue;
    accepted(result.form);
    current = result.form;
  }
  exercise(current, answers);
}

function translate(sim: Simulation, { from, to, questionId }: Rename): Simulation {
  if (questionId !== undefined) {
    const shown = sim.visibleOptions[questionId];
    if (!shown) return sim;
    return {
      ...sim,
      visibleOptions: {
        ...sim.visibleOptions,
        [questionId]: shown.map((v) => (v === from ? to : v)),
      },
    };
  }
  const id = (x: string) => (x === from ? to : x);
  const keys = <V>(record: Record<string, V>) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [id(k), v]));
  return {
    visibleQuestions: sim.visibleQuestions.map(id),
    visibleOptions: keys(sim.visibleOptions),
    requiredQuestions: sim.requiredQuestions.map(id),
    answeredQuestions: sim.answeredQuestions.map(id),
    visibleSections: sim.visibleSections.map(id),
    visibleItems: sim.visibleItems.map(id),
    failedRules: keys(sim.failedRules),
  };
}

/** Rule 2: after a rename, Conditions and Validation rules give the same results for the same answers. */
export function checkRename(form: Form, rename: Rename, answers: Answers): void {
  const result = applyOperation(form, { type: "rename_id", ...rename });
  if (!result.ok) throw new Error(`rename refused: ${result.error.message}`);
  expect(simulate(result.form, renameAnswers(answers, rename))).toEqual(
    translate(simulate(form, answers), rename),
  );
}

/** Rule 3: what some answers show is never reported as an error for being never visible. */
export function checkNeverVisible(form: Form, answerSets: readonly Answers[]): void {
  const never = new Set(
    validate(form).flatMap((issue) => {
      if (issue.severity !== "error") return [];
      if (issue.code === "question_never_visible") return [issue.location.questionId!];
      if (issue.code === "section_never_visible") return [issue.location.sectionId!];
      return [];
    }),
  );
  if (never.size === 0) return;
  for (const answers of answerSets) {
    const sim = simulate(form, answers);
    const shown = [...sim.visibleQuestions, ...sim.visibleSections].filter((id) => never.has(id));
    expect({ answers, shownButReportedNever: shown }).toEqual({
      answers,
      shownButReportedNever: [],
    });
  }
}

/** Rule 4: an accepted submission answers every visible required question and holds nothing hidden. */
export function checkSubmission(form: Form, answers: Answers): void {
  const result = cleanSubmission(form, answers);
  if (!result.ok) return;
  const clean = result.answers;
  const sim = simulate(form, clean);

  for (const id of sim.requiredQuestions) expect(Object.keys(clean)).toContain(id);
  for (const id of Object.keys(clean)) expect(sim.visibleQuestions).toContain(id);
  walkQuestions(form, (q) => {
    if (!Object.hasOwn(clean, q.id)) return;
    const value = clean[q.id];
    if ("options" in q) {
      for (const v of [value].flat()) expect(sim.visibleOptions[q.id]!).toContain(v as string);
    }
    if (q.type === "matrix" && sim.requiredQuestions.includes(q.id)) {
      expect(q.rows.filter((r) => !Object.hasOwn(value as object, r.value))).toEqual([]);
    }
  });
  expect(cleanSubmission(form, clean)).toEqual(result);
}

/** Raw JSON never makes a function throw, and what parseForm accepts it accepts again. */
export function checkParse(json: unknown): void {
  const parsed = parseForm(json);
  if (!parsed.ok) return;
  expect(parseForm(parsed.form)).toEqual(parsed);
  exercise(parsed.form, {});
}
