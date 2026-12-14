import { cleanSubmission, type Answers, type Form } from "@coforms/engine";

import type { FieldError } from "./strings";

/**
 * Every refusal of `answers` in one pass: missing required, schema errors and failed Validation
 * rules. One entry per question, the first wins. `scope` limits it to one page's questions.
 */
export function collectErrors(
  form: Form,
  answers: Answers,
  scope?: ReadonlySet<string>,
): Record<string, FieldError> {
  const out: Record<string, FieldError> = {};
  const r = cleanSubmission(form, answers);
  if (r.ok) return out;
  const inScope = (id: string) => !scope || scope.has(id);
  for (const id of r.missing) {
    if (inScope(id)) out[id] = { message: "This question is required", code: "required" };
  }
  for (const { questionId, ...e } of r.invalid) {
    if (inScope(questionId)) out[questionId] ??= e;
  }
  return out;
}
