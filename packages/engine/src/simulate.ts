import { evaluateCondition, evaluateRule, isAnswered } from "./conditions";
import {
  isQuestion,
  type Answers,
  type AnswerValue,
  type Form,
  type Item,
  type Question,
} from "./schema";
import { childSlots } from "./tree";

export type Simulation = {
  /** Visible question ids in document order. */
  visibleQuestions: string[];
  /** Visible option values per visible choice question, in declared order. */
  visibleOptions: Record<string, string[]>;
  /** Visible questions that must be answered, in document order. */
  requiredQuestions: string[];
  /** Visible questions with an answer that counts (a selection of only hidden options does not). */
  answeredQuestions: string[];
  /** Visible Section ids in order. */
  visibleSections: string[];
  /** Every visible non-Section item id (groups, text blocks, images, rows, questions) in document order. */
  visibleItems: string[];
  /**
   * Failed Validation rules per question id, for visible answered questions only. A rule that reads an
   * unset question passes. Rules see the answers of earlier visible questions and the question itself.
   */
  failedRules: Record<string, { index: number; message: string }[]>;
};

export type ConditionField = "show_if" | "required_if";

/** Where a Condition lives in the Form. */
export type ConditionSite = {
  /** The owner of the Condition: a question id, or a section, group, row, text block or image id for a `show_if`. */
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
   * Called for every visible question with its answer (selections of hidden options already
   * removed), before its children and later questions are evaluated. The returned value is what
   * later Conditions see as its answer.
   */
  resolveAnswer?: (
    question: Question,
    raw: Answers[string],
    state: { required: boolean },
  ) => Answers[string];
};

/** A selected option that its own `show_if` hides counts as not selected. */
function withoutHidden(
  q: Extract<Question, { options: unknown }>,
  raw: Answers[string],
  shown: readonly string[],
): Answers[string] {
  if (shown.length === q.options.length) return raw;
  const hidden = (v: unknown) =>
    !shown.includes(v as string) && q.options.some((o) => o.value === v);
  if (Array.isArray(raw)) return (raw as string[]).filter((v) => !hidden(v));
  return hidden(raw) ? undefined : raw;
}

/**
 * Which sections, items, options and required flags apply for `answers`.
 * Conditions are evaluated in document order against the answers of questions that
 * are visible so far; answers to hidden (or later) questions count as unset.
 * A hidden section, group, row or question hides everything inside it.
 */
export function simulate(form: Form, answers: Answers): Simulation {
  return simulateWithHooks(form, answers, {});
}

export function simulateWithHooks(form: Form, answers: Answers, hooks: SimulateHooks): Simulation {
  const out: Simulation = {
    visibleQuestions: [],
    visibleOptions: {},
    requiredQuestions: [],
    answeredQuestions: [],
    visibleSections: [],
    visibleItems: [],
    failedRules: {},
  };
  const effective: Record<string, AnswerValue> = {};

  const check = (site: ConditionSite) => {
    const result = evaluateCondition(site.condition, effective);
    hooks.onCondition?.(site, result);
    return result;
  };

  const hidden = (id: string, show_if: string | undefined) =>
    show_if !== undefined && !check({ questionId: id, field: "show_if", condition: show_if });

  const visitQuestion = (q: Question) => {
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
    let raw = Object.hasOwn(answers, q.id) ? answers[q.id] : undefined;
    if ("options" in q) raw = withoutHidden(q, raw, out.visibleOptions[q.id]!);
    const a = hooks.resolveAnswer ? hooks.resolveAnswer(q, raw, { required }) : raw;
    if (!isAnswered(a)) return;
    out.answeredQuestions.push(q.id);
    effective[q.id] = a as AnswerValue;
    const failed = (q.validations ?? []).flatMap((v, index) =>
      evaluateRule(v.rule, effective) ? [] : [{ index, message: v.message }],
    );
    if (failed.length > 0) out.failedRules[q.id] = failed;
  };

  const visit = (item: Item) => {
    if (hidden(item.id, item.show_if)) return;
    out.visibleItems.push(item.id);
    if (isQuestion(item)) visitQuestion(item);
    for (const slot of childSlots(item)) slot.items.forEach(visit);
  };

  for (const s of form.sections) {
    if (hidden(s.id, s.show_if)) continue;
    out.visibleSections.push(s.id);
    s.items.forEach(visit);
  }
  return out;
}
