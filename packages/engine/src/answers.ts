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

function isDatetimeValue(mode: "date" | "time" | "datetime", s: string): boolean {
  if (mode === "date") return isCalendarDate(s);
  if (mode === "time") return TIME.test(s);
  const m = DATETIME.exec(s);
  return m !== null && isCalendarDate(m[1]!) && TIME.test(m[2]!);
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
    .min(1, "Select at least one option")
    .superRefine((values, ctx) => {
      const problem = uniqueValuesOf(values, allowed, "option");
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    });
}

/**
 * The Zod schema a respondent's answer to `question` must satisfy, ignoring
 * visibility. Option-level `show_if` is applied by `cleanSubmission`, not here.
 */
export function answerSchema(question: Question): z.ZodType<AnswerValue> {
  const q = question;
  switch (q.type) {
    case "text":
      return z.string().max(TEXT_MAX_LENGTH, `Text must be at most ${TEXT_MAX_LENGTH} characters`);
    case "long_text":
      return z
        .string()
        .max(LONG_TEXT_MAX_LENGTH, `Text must be at most ${LONG_TEXT_MAX_LENGTH} characters`);
    case "number": {
      let s = z
        .number({ error: "Answer must be a number" })
        .finite("Answer must be a finite number");
      if (q.decimals === 0) s = s.int("Answer must be a whole number");
      else if (q.decimals !== undefined) {
        const scale = 10 ** q.decimals;
        // shortcut: toPrecision(12) absorbs float noise; upgrade if numbers beyond 12 significant digits matter.
        s = s.refine(
          (v) => Number.isInteger(Number((v * scale).toPrecision(12))),
          `Answer may have at most ${q.decimals} decimal place(s)`,
        );
      }
      if (q.min !== undefined) s = s.min(q.min, `Answer must be at least ${q.min}`);
      if (q.max !== undefined) s = s.max(q.max, `Answer must be at most ${q.max}`);
      return s;
    }
    case "email":
      return z.string().regex(EMAIL, "Enter a valid email address");
    case "phone":
      return z
        .string()
        .regex(/^\+?[0-9 ()\-.]+$/, "Enter a valid phone number")
        .refine((s) => {
          const digits = s.replace(/\D/g, "").length;
          return digits >= 6 && digits <= 15;
        }, "Enter a valid phone number");
    case "url":
      return z
        .string()
        .max(TEXT_MAX_LENGTH, `URL must be at most ${TEXT_MAX_LENGTH} characters`)
        .refine(isHttpUrl, "Enter a full web address starting with http:// or https://");
    case "datetime": {
      const mode = q.mode ?? "datetime";
      const hint = {
        date: "a date as YYYY-MM-DD",
        time: "a time as HH:MM",
        datetime: "a date and time as YYYY-MM-DDTHH:MM",
      }[mode];
      return z
        .string()
        .refine((s) => isDatetimeValue(mode, s), `Answer must be ${hint}`)
        .refine(
          (s) => mode === "time" || q.minDate === undefined || s.slice(0, 10) >= q.minDate,
          `Date must be on or after ${q.minDate}`,
        )
        .refine(
          (s) => mode === "time" || q.maxDate === undefined || s.slice(0, 10) <= q.maxDate,
          `Date must be on or before ${q.maxDate}`,
        );
    }
    case "single_choice":
    case "dropdown": {
      const allowed = new Set(q.options.map((o) => o.value));
      return z.string().refine((v) => allowed.has(v), {
        error: `Choose one of: ${[...allowed].join(", ")}`,
      });
    }
    case "multi_choice": {
      let s = listOfOptions(q);
      const { minSelections: lo, maxSelections: hi } = q;
      if (lo !== undefined) s = s.min(lo, `Select at least ${lo} option(s)`);
      if (hi !== undefined) s = s.max(hi, `Select at most ${hi} option(s)`);
      return s;
    }
    case "ranking":
      return listOfOptions(q);
    case "rating": {
      const scale = q.scale ?? RATING_DEFAULT_SCALE;
      return z
        .number({ error: `Rating must be a whole number from 1 to ${scale}` })
        .int(`Rating must be a whole number from 1 to ${scale}`)
        .min(1, `Rating must be from 1 to ${scale}`)
        .max(scale, `Rating must be from 1 to ${scale}`);
    }
    case "nps":
      return z
        .number({ error: "Score must be a whole number from 0 to 10" })
        .int("Score must be a whole number from 0 to 10")
        .min(0, "Score must be from 0 to 10")
        .max(10, "Score must be from 0 to 10");
    case "matrix": {
      const rows = new Set(q.rows.map((r) => r.value));
      const columns = new Set(q.columns.map((c) => c.value));
      return z.record(z.string(), z.string()).superRefine((value, ctx) => {
        for (const [row, column] of Object.entries(value)) {
          if (!rows.has(row)) {
            ctx.addIssue({
              code: "custom",
              message: `Unknown row "${row}". Valid rows: ${[...rows].join(", ")}`,
            });
          } else if (!columns.has(column)) {
            ctx.addIssue({
              code: "custom",
              message: `Row "${row}": unknown column "${column}". Valid columns: ${[...columns].join(", ")}`,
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
        .max(SIGNATURE_MAX_LENGTH, "Signature image is too large")
        .refine(
          (s) => SIGNATURE_DATA_URL.test(s) || fileId.safeParse(s).success,
          "Signature must be an image data URL or an uploaded file id",
        );
    case "file_upload":
      return z
        .array(fileId, { error: "Answer must be a list of uploaded file ids" })
        .min(1, "Upload at least one file")
        .max(q.maxFiles, `Upload at most ${q.maxFiles} file(s)`)
        .refine((ids) => new Set(ids).size === ids.length, "Each file may be listed only once");
  }
}
