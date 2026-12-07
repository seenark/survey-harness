import { evaluateCondition, isAnswered } from "./conditions";
import type { Answers, AnswerValue, Form, Question } from "./schema";

export type Simulation = {
  /** Visible question ids in document order. */
  visibleQuestions: string[];
  /** Visible option values per visible choice question, in declared order. */
  visibleOptions: Record<string, string[]>;
  /** Visible questions that must be answered, in document order. */
  requiredQuestions: string[];
};

export type ConditionField = "show_if" | "required_if";

/** Where a Condition lives in the Form. */
export type ConditionSite = {
  questionId: string;
  /** Set for an option's `show_if`. */
  optionValue?: string;
  field: ConditionField;
  condition: string;
};

export type SimulateHooks = {
  /** Called each time a Condition is evaluated (only Conditions that are reached) with its result. */
  onCondition?: (site: ConditionSite, result: boolean) => void;
  /**
   * Called for every visible question with its raw answer, before its children and later
   * questions are evaluated. The returned value is what later Conditions see as its answer.
   */
  resolveAnswer?: (
    question: Question,
    raw: Answers[string],
    state: { visibleOptions: string[] | undefined; required: boolean },
  ) => Answers[string];
};

/**
 * Which questions, options and required flags apply for `answers`.
 * Conditions are evaluated in document order against the answers of questions that
 * are visible so far; answers to hidden (or later) questions count as unset.
 */
export function simulate(form: Form, answers: Answers): Simulation {
  return simulateWithHooks(form, answers, {});
}

export function simulateWithHooks(form: Form, answers: Answers, hooks: SimulateHooks): Simulation {
  const out: Simulation = { visibleQuestions: [], visibleOptions: {}, requiredQuestions: [] };
  const effective: Record<string, AnswerValue> = {};

  const check = (site: ConditionSite) => {
    const result = evaluateCondition(site.condition, effective);
    hooks.onCondition?.(site, result);
    return result;
  };

  const visit = (q: Question) => {
    if (
      q.show_if !== undefined &&
      !check({ questionId: q.id, field: "show_if", condition: q.show_if })
    ) {
      return;
    }
    out.visibleQuestions.push(q.id);
    if ("options" in q) {
      out.visibleOptions[q.id] = q.options
        .filter(
          (o) =>
            o.show_if === undefined ||
            check({
              questionId: q.id,
              optionValue: o.value,
              field: "show_if",
              condition: o.show_if,
            }),
        )
        .map((o) => o.value);
    }
    const requiredIf =
      q.required_if !== undefined &&
      check({ questionId: q.id, field: "required_if", condition: q.required_if });
    const required = q.required === true || requiredIf;
    if (required) out.requiredQuestions.push(q.id);
    const raw = answers[q.id];
    const a = hooks.resolveAnswer
      ? hooks.resolveAnswer(q, raw, { visibleOptions: out.visibleOptions[q.id], required })
      : raw;
    if (isAnswered(a)) effective[q.id] = a as AnswerValue;
    for (const c of q.children ?? []) visit(c);
  };

  for (const s of form.sections) for (const q of s.questions) visit(q);
  return out;
}
