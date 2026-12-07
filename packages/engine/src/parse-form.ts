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

/** Checks a document against the schema, then for duplicate ids. Messages are written for an AI client. */
export function parseForm(json: unknown): ParseResult {
  const r = Form.safeParse(json);
  if (!r.success) return { ok: false, errors: zodIssues(r.error) };
  const dups = duplicateIdErrors(r.data.sections);
  if (dups.length > 0) return { ok: false, errors: dups };
  return { ok: true, form: r.data };
}
