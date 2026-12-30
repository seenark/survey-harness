import { z } from "zod";
import { fileId, RATING_DEFAULT_SCALE, type AnswerValue, type Question } from "./schema";

export const TEXT_MAX_LENGTH = 2_000;
export const LONG_TEXT_MAX_LENGTH = 20_000;
/** A drawn signature as an inline image. Uploaded signatures are referenced by file id instead. */
const SIGNATURE_DATA_URL = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;
/** Longest accepted signature data URL (characters), about 225 KB of image. */
export const SIGNATURE_MAX_LENGTH = 300_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const DATETIME = /^(\d{4}-\d{2}-\d{2})T(.+?)(Z|[+-][01]\d:[0-5]\d)?$/;

function isHttpUrl(s: string): boolean {
  try {
    const { protocol } = new URL(s);
    return (protocol === "http:" || protocol === "https:") && !/\s/.test(s);
  } catch {
    return false;
  }
}

function isCalendarDate(s: string): boolean {
  const m = DATE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** In datetime mode a date alone has the right format; its missing time is refused separately. */
function isDatetimeValue(mode: "date" | "time" | "datetime", s: string): boolean {
  if (mode === "date") return isCalendarDate(s);
  if (mode === "time") return TIME.test(s);
  const m = DATETIME.exec(s);
  if (m === null) return isCalendarDate(s);
  return isCalendarDate(m[1]!) && TIME.test(m[2]!);
}

/**
 * Stable code of a respondent-facing answer error. Messages are English (they also serve the AI);
 * clients translate by code and `params`. `invalid` covers tampered or stale input.
 */
export type AnswerErrorCode =
  | "required"
  | "invalid"
  | "text_too_long"
  | "not_a_number"
  | "not_an_integer"
  | "too_many_decimals"
  | "number_min"
  | "number_max"
  | "email"
  | "phone"
  | "url"
  | "date_format"
  | "date_min"
  | "date_max"
  | "time_required"
  | "select_min"
  | "select_max"
  | "rating"
  | "nps"
  | "consent_required"
  | "matrix_incomplete"
  | "files_min"
  | "files_max";

export type AnswerErrorParams = Record<string, string | number>;

/** A zod refine option that tags its issue with a code. */
const bad = (code: AnswerErrorCode, message: string, params: AnswerErrorParams = {}) => ({
  error: message,
  params: { code, ...params },
});

/** The code and params of a zod issue raised by `answerSchema(q)`. */
export function answerIssueCode(
  q: Question,
  issue: { code: string; params?: unknown },
): { code: AnswerErrorCode; params?: AnswerErrorParams } {
  const { code, ...params } = ((issue.code === "custom" ? issue.params : undefined) ?? {}) as {
    code?: AnswerErrorCode;
  } & AnswerErrorParams;
  if (code) return Object.keys(params).length > 0 ? { code, params } : { code };
  // Untagged issue: the answer has the wrong JSON type.
  if (q.type === "number") return { code: "not_a_number" };
  if (q.type === "rating")
    return { code: "rating", params: { scale: q.scale ?? RATING_DEFAULT_SCALE } };
  if (q.type === "nps") return { code: "nps" };
  return { code: "invalid" };
}

function uniqueValuesOf(values: readonly string[], allowed: ReadonlySet<string>, what: string) {
  const unknown = values.filter((v) => !allowed.has(v));
  if (unknown.length > 0) {
    return `Unknown ${what} ${unknown.map((v) => `"${v}"`).join(", ")}. Valid: ${[...allowed].join(", ")}`;
  }
  if (new Set(values).size !== values.length) return `Each ${what} may appear only once`;
  return null;
}

function listOfOptions(q: Extract<Question, { options: unknown }>) {
  const allowed = new Set(q.options.map((o) => o.value));
  return z
    .array(z.string())
    .refine((v) => v.length >= 1, bad("select_min", "Select at least one option", { min: 1 }))
    .superRefine((values, ctx) => {
      const problem = uniqueValuesOf(values, allowed, "option");
      if (problem) ctx.addIssue({ code: "custom", message: problem, params: { code: "invalid" } });
    });
}

/**
 * The Zod schema a respondent's answer to `question` must satisfy, ignoring
 * visibility. Option-level `show_if` is applied by `simulate`, not here.
 */
export function answerSchema(question: Question): z.ZodType<AnswerValue> {
  const q = question;
  switch (q.type) {
    case "text":
      return z.string().refine(
        (v) => v.length <= TEXT_MAX_LENGTH,
        bad("text_too_long", `Text must be at most ${TEXT_MAX_LENGTH} characters`, {
          max: TEXT_MAX_LENGTH,
        }),
      );
    case "long_text":
      return z.string().refine(
        (v) => v.length <= LONG_TEXT_MAX_LENGTH,
        bad("text_too_long", `Text must be at most ${LONG_TEXT_MAX_LENGTH} characters`, {
          max: LONG_TEXT_MAX_LENGTH,
        }),
      );
    case "number": {
      let s = z
        .number({ error: "Answer must be a number" })
        .finite(bad("not_a_number", "Answer must be a finite number"));
      if (q.decimals === 0) {
        s = s.refine(Number.isInteger, bad("not_an_integer", "Answer must be a whole number"));
      } else if (q.decimals !== undefined) {
        const scale = 10 ** q.decimals;
        // shortcut: toPrecision(12) absorbs float noise; upgrade if numbers beyond 12 significant digits matter.
        s = s.refine(
          (v) => Number.isInteger(Number((v * scale).toPrecision(12))),
          bad("too_many_decimals", `Answer may have at most ${q.decimals} decimal place(s)`, {
            decimals: q.decimals,
          }),
        );
      }
      if (q.min !== undefined) {
        const min = q.min;
        s = s.refine((v) => v >= min, bad("number_min", `Answer must be at least ${min}`, { min }));
      }
      if (q.max !== undefined) {
        const max = q.max;
        s = s.refine((v) => v <= max, bad("number_max", `Answer must be at most ${max}`, { max }));
      }
      return s;
    }
    case "email":
      return z.string().refine((v) => EMAIL.test(v), bad("email", "Enter a valid email address"));
    case "phone":
      return z
        .string()
        .refine((v) => /^\+?[0-9 ()\-.]+$/.test(v), bad("phone", "Enter a valid phone number"))
        .refine(
          (s) => {
            const digits = s.replace(/\D/g, "").length;
            return digits >= 6 && digits <= 15;
          },
          bad("phone", "Enter a valid phone number"),
        );
    case "url":
      return z
        .string()
        .refine(
          (v) => v.length <= TEXT_MAX_LENGTH,
          bad("text_too_long", `URL must be at most ${TEXT_MAX_LENGTH} characters`, {
            max: TEXT_MAX_LENGTH,
          }),
        )
        .refine(
          isHttpUrl,
          bad("url", "Enter a full web address starting with http:// or https://"),
        );
    case "datetime": {
      const mode = q.mode ?? "datetime";
      const hint = {
        date: "a date as YYYY-MM-DD",
        time: "a time as HH:MM",
        datetime: "a date and time as YYYY-MM-DDTHH:MM",
      }[mode];
      return z
        .string()
        .refine(
          (s) => isDatetimeValue(mode, s),
          bad("date_format", `Answer must be ${hint}`, { mode }),
        )
        .refine(
          (s) => mode === "time" || q.minDate === undefined || s.slice(0, 10) >= q.minDate,
          bad("date_min", `Date must be on or after ${q.minDate}`, { min: q.minDate ?? "" }),
        )
        .refine(
          (s) => mode === "time" || q.maxDate === undefined || s.slice(0, 10) <= q.maxDate,
          bad("date_max", `Date must be on or before ${q.maxDate}`, { max: q.maxDate ?? "" }),
        )
        .refine(
          (s) => mode !== "datetime" || !isCalendarDate(s),
          bad("time_required", "The time is missing: answer a date and time as YYYY-MM-DDTHH:MM"),
        );
    }
    case "single_choice":
    case "dropdown": {
      const allowed = new Set(q.options.map((o) => o.value));
      return z
        .string()
        .refine((v) => allowed.has(v), bad("invalid", `Choose one of: ${[...allowed].join(", ")}`));
    }
    case "multi_choice": {
      let s = listOfOptions(q);
      const { minSelections: lo, maxSelections: hi } = q;
      if (lo !== undefined) {
        s = s.refine(
          (v) => v.length >= lo,
          bad("select_min", `Select at least ${lo} option(s)`, { min: lo }),
        );
      }
      if (hi !== undefined) {
        s = s.refine(
          (v) => v.length <= hi,
          bad("select_max", `Select at most ${hi} option(s)`, { max: hi }),
        );
      }
      return s;
    }
    case "ranking":
      return listOfOptions(q);
    case "rating": {
      const scale = q.scale ?? RATING_DEFAULT_SCALE;
      return z
        .number({ error: `Rating must be a whole number from 1 to ${scale}` })
        .refine(
          (v) => Number.isInteger(v) && v >= 1 && v <= scale,
          bad("rating", `Rating must be a whole number from 1 to ${scale}`, { scale }),
        );
    }
    case "nps":
      return z
        .number({ error: "Score must be a whole number from 0 to 10" })
        .refine(
          (v) => Number.isInteger(v) && v >= 0 && v <= 10,
          bad("nps", "Score must be a whole number from 0 to 10"),
        );
    case "matrix": {
      const rows = new Set(q.rows.map((r) => r.value));
      const columns = new Set(q.columns.map((c) => c.value));
      return z.record(z.string(), z.string()).superRefine((value, ctx) => {
        for (const [row, column] of Object.entries(value)) {
          if (!rows.has(row)) {
            ctx.addIssue({
              code: "custom",
              message: `Unknown row "${row}". Valid rows: ${[...rows].join(", ")}`,
              params: { code: "invalid" },
            });
          } else if (!columns.has(column)) {
            ctx.addIssue({
              code: "custom",
              message: `Row "${row}": unknown column "${column}". Valid columns: ${[...columns].join(", ")}`,
              params: { code: "invalid" },
            });
          }
        }
      });
    }
    case "consent":
      return z.boolean({ error: "Consent must be true or false" });
    case "signature":
      return z
        .string()
        .refine(
          (s) => s.length <= SIGNATURE_MAX_LENGTH,
          bad("invalid", "Signature image is too large"),
        )
        .refine(
          (s) => SIGNATURE_DATA_URL.test(s) || fileId.safeParse(s).success,
          bad("invalid", "Signature must be an image data URL or an uploaded file id"),
        );
    case "file_upload":
      return z
        .array(fileId, { error: "Answer must be a list of uploaded file ids" })
        .refine((ids) => ids.length >= 1, bad("files_min", "Upload at least one file"))
        .refine(
          (ids) => ids.length <= q.maxFiles,
          bad("files_max", `Upload at most ${q.maxFiles} file(s)`, { max: q.maxFiles }),
        )
        .refine(
          (ids) => new Set(ids).size === ids.length,
          bad("invalid", "Each file may be listed only once"),
        );
  }
}
