import { answerSchema } from "./answers";
import { simulate } from "./simulate";
import { walkQuestions } from "./tree";
import type { Answers, AnswerValue, Form, Question } from "./schema";

/** Raw URL text as the answer type expects it, or undefined when the type cannot be prefilled. */
function parseParam(q: Question, raw: string): AnswerValue | undefined {
  switch (q.type) {
    case "number":
    case "rating":
    case "nps":
      return raw.trim() === "" ? undefined : Number(raw);
    case "consent":
      return raw === "true" ? true : undefined;
    case "multi_choice":
    case "ranking":
      return raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    case "matrix":
    case "signature":
    case "file_upload":
      return undefined;
    default:
      return raw;
  }
}

/**
 * Answers for the questions that opt in with `prefill_from_url`, read from the link's query
 * parameters (key = question id). Values that fail the question's answer schema, or that name an
 * option hidden by the other prefilled answers, are dropped.
 */
export function prefillFromParams(form: Form, params: Record<string, string>): Answers {
  const answers: Record<string, AnswerValue> = {};
  const questions: Question[] = [];
  walkQuestions(form, (q) => {
    const raw = q.prefill_from_url ? params[q.id] : undefined;
    if (raw === undefined) return;
    const value = parseParam(q, raw);
    if (value !== undefined && answerSchema(q).safeParse(value).success) {
      answers[q.id] = value;
      questions.push(q);
    }
  });
  const { visibleOptions } = simulate(form, answers);
  for (const q of questions) {
    const shown = visibleOptions[q.id];
    const v = answers[q.id];
    if (shown && (Array.isArray(v) ? v : [v]).some((x) => !shown.includes(x as string))) {
      delete answers[q.id];
    }
  }
  return answers;
}
