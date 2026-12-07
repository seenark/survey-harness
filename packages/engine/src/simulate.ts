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

/**
 * Which questions, options and required flags apply for `answers`.
 * Conditions are evaluated in document order against the answers of questions that
 * are visible so far; answers to hidden (or later) questions count as unset.
 */
export function simulate(form: Form, answers: Answers): Simulation {
  const out: Simulation = { visibleQuestions: [], visibleOptions: {}, requiredQuestions: [] };
  const effective: Record<string, AnswerValue> = {};

  const visit = (q: Question) => {
    if (q.show_if !== undefined && !evaluateCondition(q.show_if, effective)) return;
    out.visibleQuestions.push(q.id);
    if ("options" in q) {
      out.visibleOptions[q.id] = q.options
        .filter((o) => o.show_if === undefined || evaluateCondition(o.show_if, effective))
        .map((o) => o.value);
    }
    if (
      q.required === true ||
      (q.required_if !== undefined && evaluateCondition(q.required_if, effective))
    ) {
      out.requiredQuestions.push(q.id);
    }
    const a = answers[q.id];
    if (isAnswered(a)) effective[q.id] = a as AnswerValue;
    for (const c of q.children ?? []) visit(c);
  };

  for (const s of form.sections) for (const q of s.questions) visit(q);
  return out;
}
