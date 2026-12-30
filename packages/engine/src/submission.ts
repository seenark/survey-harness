import {
  answerIssueCode,
  answerSchema,
  type AnswerErrorCode,
  type AnswerErrorParams,
} from "./answers";
import { isAnswered } from "./conditions";
import type { Answers, AnswerValue, Form } from "./schema";
import { simulateWithHooks } from "./simulate";

/**
 * `message` is English (for the AI). Respondent UIs translate by `code` and `params`; a message
 * without a code is a Validation rule the author wrote in the Form's language.
 */
export type SubmissionError = {
  questionId: string;
  message: string;
  code?: AnswerErrorCode;
  params?: AnswerErrorParams;
};

export type CleanSubmission =
  | { ok: true; answers: Record<string, AnswerValue> }
  | {
      ok: false;
      /** Visible required questions left unanswered. */
      missing: string[];
      /** Answers that are present but refused. */
      invalid: SubmissionError[];
    };

/**
 * Validates a respondent's raw answers against the Form and returns the answers to store.
 *
 * - Answers to unknown questions, or to questions hidden (directly or by a hidden section, group or row), are dropped.
 * - Choice values must be options of the question. A selected option hidden by its own `show_if`
 *   counts as not selected: it is not counted, not stored, and does not satisfy `required`.
 * - A required question must be answered (a required consent must be accepted, a required matrix needs every row).
 * - Empty answers to optional questions are dropped.
 * - A visible answer that fails a Validation rule is an error carrying the rule's message.
 * - File answers are checked for count only; type and size are checked at upload.
 */
export function cleanSubmission(
  form: Form,
  answers: Readonly<Record<string, unknown>>,
): CleanSubmission {
  const missing: string[] = [];
  const invalid: SubmissionError[] = [];
  const clean: Record<string, AnswerValue> = {};

  const { failedRules } = simulateWithHooks(form, answers as Answers, {
    resolveAnswer(q, raw, { required }) {
      const fail = (
        message: string,
        code: AnswerErrorCode = "invalid",
        params?: AnswerErrorParams,
      ) => {
        invalid.push({ questionId: q.id, message, code, ...(params ? { params } : {}) });
        return undefined;
      };
      const unanswered = () => {
        if (required) missing.push(q.id);
        return undefined;
      };
      if (!isAnswered(raw)) return unanswered();

      const parsed = answerSchema(q).safeParse(raw);
      if (!parsed.success) {
        const { code, params } = answerIssueCode(q, parsed.error.issues[0]!);
        return fail(parsed.error.issues.map((i) => i.message).join("; "), code, params);
      }
      const value = parsed.data;
      // Parsing drops a `__proto__` row, which can leave a matrix empty.
      if (!isAnswered(value)) return unanswered();

      if (q.type === "consent" && value === false && required) {
        return fail("This consent is required and must be accepted", "consent_required");
      }
      if (q.type === "matrix" && required) {
        const given = value as Readonly<Record<string, string>>;
        const missing = q.rows.filter((r) => !Object.hasOwn(given, r.value)).map((r) => r.value);
        if (missing.length > 0)
          return fail(`Answer every row; missing: ${missing.join(", ")}`, "matrix_incomplete");
      }
      clean[q.id] = value;
      return value;
    },
  });

  for (const [questionId, failed] of Object.entries(failedRules)) {
    for (const f of failed) invalid.push({ questionId, message: f.message });
  }

  return missing.length > 0 || invalid.length > 0
    ? { ok: false, missing, invalid }
    : { ok: true, answers: clean };
}
