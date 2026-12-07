import { z } from "zod";
import { Form, questionTypes, type Question } from "./schema";

export type FormError = {
  /** Where the problem is, e.g. `sections[0].questions[1].options[2].value`. Empty for the document root. */
  path: string;
  message: string;
};

export type ParseResult = { ok: true; form: Form } | { ok: false; errors: FormError[] };

export function formatPath(path: readonly PropertyKey[]): string {
  let s = "";
  for (const p of path) s += typeof p === "number" ? `[${p}]` : s ? `.${String(p)}` : String(p);
  return s;
}

export function zodIssues(error: z.ZodError): FormError[] {
  return error.issues.map((i) => {
    let message = i.message;
    if (i.code === "invalid_union" && "note" in i) {
      message = `Unknown question type. Valid types: ${questionTypes.join(", ")}`;
    } else if (i.code === "unrecognized_keys") {
      message = `Unknown key(s) ${i.keys.map((k) => `"${k}"`).join(", ")}. Remove them or fix the spelling`;
    }
    return { path: formatPath(i.path), message };
  });
}

/** Duplicate ids/values anywhere inside `questions` (a subtree or a whole form). */
export function duplicateIdErrors(
  sections: readonly { id: string; questions: readonly Question[] }[],
  basePath: (sectionIndex: number) => string = (i) => `sections[${i}]`,
  taken: ReadonlySet<string> = new Set(),
): FormError[] {
  const errors: FormError[] = [];
  const seenQ = new Map<string, string>(Array.from(taken, (id) => [id, "(existing)"]));
  const seenS = new Map<string, string>();
  const go = (questions: readonly Question[], path: string) => {
    questions.forEach((q, i) => {
      const here = `${path}[${i}]`;
      if (seenQ.has(q.id)) {
        errors.push({
          path: `${here}.id`,
          message: `Duplicate question id "${q.id}". Ids must be unique across the whole Form; rename one of them`,
        });
      } else seenQ.set(q.id, here);
      if ("options" in q) {
        const vals = new Set<string>();
        q.options.forEach((o, j) => {
          if (vals.has(o.value)) {
            errors.push({
              path: `${here}.options[${j}].value`,
              message: `Duplicate option value "${o.value}" in question ${q.id}. Option values must be unique within a question`,
            });
          }
          vals.add(o.value);
        });
      }
      if (q.children) go(q.children, `${here}.children`);
    });
  };
  sections.forEach((s, i) => {
    const sp = basePath(i);
    if (seenS.has(s.id)) {
      errors.push({
        path: `${sp}.id`,
        message: `Duplicate section id "${s.id}". Section ids must be unique`,
      });
    } else seenS.set(s.id, sp);
    go(s.questions, `${sp}.questions`);
  });
  return errors;
}
/** Cross-field limits that the object schemas cannot express (min <= max and the like). */
export function constraintErrors(
  sections: readonly { questions: readonly Question[] }[],
  basePath: (sectionIndex: number) => string = (i) => `sections[${i}]`,
): FormError[] {
  const errors: FormError[] = [];
  const go = (questions: readonly Question[], path: string) => {
    questions.forEach((q, i) => {
      const here = `${path}[${i}]`;
      const bad = (field: string, message: string) =>
        errors.push({ path: `${here}.${field}`, message: `${q.id}: ${message}` });
      if (q.type === "number" && q.min !== undefined && q.max !== undefined && q.min > q.max) {
        bad("min", `min (${q.min}) is greater than max (${q.max}). Swap them or lower min`);
      }
      if (q.type === "multi_choice") {
        const { minSelections: lo, maxSelections: hi } = q;
        if (lo !== undefined && hi !== undefined && lo > hi) {
          bad("minSelections", `minSelections (${lo}) is greater than maxSelections (${hi})`);
        }
        if (lo !== undefined && lo > q.options.length) {
          bad("minSelections", `minSelections (${lo}) exceeds the ${q.options.length} option(s)`);
        }
        if (hi !== undefined && hi < 1) bad("maxSelections", "maxSelections must be at least 1");
      }
      if (q.type === "matrix") {
        for (const key of ["rows", "columns"] as const) {
          const seen = new Set<string>();
          q[key].forEach((item, j) => {
            if (seen.has(item.value)) {
              errors.push({
                path: `${here}.${key}[${j}].value`,
                message: `Duplicate ${key.slice(0, -1)} value "${item.value}" in question ${q.id}. Values must be unique within ${key}`,
              });
            }
            seen.add(item.value);
          });
        }
      }
      if (q.children) go(q.children, `${here}.children`);
    });
  };
  sections.forEach((s, i) => go(s.questions, `${basePath(i)}.questions`));
  return errors;
}

/** Checks a document against the schema, then for duplicate ids and cross-field limits. Messages are written for an AI client. */
export function parseForm(json: unknown): ParseResult {
  const r = Form.safeParse(json);
  if (!r.success) return { ok: false, errors: zodIssues(r.error) };
  const errors = [...duplicateIdErrors(r.data.sections), ...constraintErrors(r.data.sections)];
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, form: r.data };
}
