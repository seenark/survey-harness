import { answerSchema } from "./answers";
import { isAnswered } from "./conditions";
import type { Answers, AnswerValue, Form } from "./schema";
import { simulateWithHooks } from "./simulate";

export type SubmissionError = { questionId: string; message: string };

export type CleanSubmission =
  | { ok: true; answers: Record<string, AnswerValue> }
  | { ok: false; errors: SubmissionError[] };

/**
 * Validates a respondent's raw answers against the Form and returns the answers to store.
 *
 * - Answers to unknown or hidden questions are dropped.
 * - Choice values must belong to the question's visible options; a value from a hidden option is an error.
 * - A required question must be answered (a required consent must be accepted, a required matrix needs every row).
 * - Empty answers to optional questions are dropped.
 * - File answers are checked for count only; type and size are checked at upload.
 */
export function cleanSubmission(
  form: Form,
  answers: Readonly<Record<string, unknown>>,
): CleanSubmission {
  const errors: SubmissionError[] = [];
  const clean: Record<string, AnswerValue> = {};

  simulateWithHooks(form, answers as Answers, {
    resolveAnswer(q, raw, { visibleOptions, required }) {
      const fail = (message: string) => {
        errors.push({ questionId: q.id, message });
        return undefined;
      };
      if (!isAnswered(raw)) {
        if (required) return fail("This question is required");
        return undefined;
      }

      const parsed = answerSchema(q).safeParse(raw);
      if (!parsed.success) {
        return fail(parsed.error.issues.map((i) => i.message).join("; "));
      }
      const value = parsed.data;

      if (q.type === "consent" && value === false && required) {
        return fail("This consent is required and must be accepted");
      }
      if (q.type === "matrix" && required) {
        const given = value as Readonly<Record<string, string>>;
        const missing = q.rows.filter((r) => given[r.value] === undefined).map((r) => r.value);
        if (missing.length > 0) return fail(`Answer every row; missing: ${missing.join(", ")}`);
      }
      if (visibleOptions !== undefined) {
        const chosen = typeof value === "string" ? [value] : (value as readonly string[]);
        const hidden = chosen.filter((v) => !visibleOptions.includes(v));
        if (hidden.length > 0) {
          return fail(
            `Option(s) ${hidden.map((v) => `"${v}"`).join(", ")} are not available. Available: ${visibleOptions.join(", ")}`,
          );
        }
      }
      clean[q.id] = value;
      return value;
    },
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, answers: clean };
}
