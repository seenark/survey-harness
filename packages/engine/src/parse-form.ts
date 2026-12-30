import { z } from "zod";
import { Form, isQuestion, itemTypes, MAX_GROUP_DEPTH, rowCellTypes, type Item } from "./schema";
import { childSlots } from "./tree";

export type FormError = {
  /** Where the problem is, e.g. `sections[0].items[1].options[2].value`. Empty for the document root. */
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
      const valid = i.path.includes("columns") ? rowCellTypes : itemTypes;
      message = `Unknown item type. Valid types: ${valid.join(", ")}`;
    } else if (i.code === "unrecognized_keys") {
      message = `Unknown key(s) ${i.keys.map((k) => `"${k}"`).join(", ")}. Remove them or fix the spelling`;
    }
    return { path: formatPath(i.path), message };
  });
}

type SectionLike = { id: string; items: readonly Item[] };

/** Calls `visit` for every item with its path, document order. */
function eachItem(
  items: readonly Item[],
  path: string,
  visit: (item: Item, here: string) => void,
): void {
  items.forEach((item, i) => {
    const here = `${path}[${i}]`;
    visit(item, here);
    for (const slot of childSlots(item)) eachItem(slot.items, `${here}.${slot.path}`, visit);
  });
}

/** Duplicate ids/values anywhere inside `sections` (a subtree or a whole form). Section and item ids share one namespace. */
export function duplicateIdErrors(
  sections: readonly SectionLike[],
  basePath: (sectionIndex: number) => string = (i) => `sections[${i}]`,
  taken: ReadonlySet<string> = new Set(),
): FormError[] {
  const errors: FormError[] = [];
  const seen = new Set<string>(taken);
  const claim = (id: string, path: string) => {
    if (seen.has(id)) {
      errors.push({
        path,
        message: `Duplicate id "${id}". Ids must be unique across the whole Form (sections, questions, groups, text blocks, images and rows); rename one of them`,
      });
    } else seen.add(id);
  };
  sections.forEach((s, i) => {
    const sp = basePath(i);
    claim(s.id, `${sp}.id`);
    eachItem(s.items, `${sp}.items`, (item, here) => {
      claim(item.id, `${here}.id`);
      if ("options" in item) {
        const vals = new Set<string>();
        item.options.forEach((o, j) => {
          if (vals.has(o.value)) {
            errors.push({
              path: `${here}.options[${j}].value`,
              message: `Duplicate option value "${o.value}" in question ${item.id}. Option values must be unique within a question`,
            });
          }
          vals.add(o.value);
        });
      }
    });
  });
  return errors;
}

/** Cross-field limits that the object schemas cannot express (min <= max, group depth and the like). */
export function constraintErrors(
  sections: readonly SectionLike[],
  basePath: (sectionIndex: number) => string = (i) => `sections[${i}]`,
): FormError[] {
  const errors: FormError[] = [];
  const go = (items: readonly Item[], path: string, groupDepth: number) => {
    items.forEach((item, i) => {
      const here = `${path}[${i}]`;
      const bad = (field: string, message: string) =>
        errors.push({ path: `${here}.${field}`, message: `${item.id}: ${message}` });
      const depth = item.type === "group" ? groupDepth + 1 : groupDepth;
      if (item.type === "group" && depth > MAX_GROUP_DEPTH) {
        bad(
          "type",
          `groups are nested ${depth} deep; at most ${MAX_GROUP_DEPTH} are allowed. Flatten the groups`,
        );
      }
      if (isQuestion(item)) {
        const q = item;
        if (q.type === "number" && q.min !== undefined && q.max !== undefined && q.min > q.max) {
          bad("min", `min (${q.min}) is greater than max (${q.max}). Swap them or lower min`);
        }
        if (
          q.type === "datetime" &&
          q.minDate !== undefined &&
          q.maxDate !== undefined &&
          q.minDate > q.maxDate
        ) {
          bad("minDate", `minDate (${q.minDate}) is later than maxDate (${q.maxDate})`);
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
            q[key].forEach((m, j) => {
              if (seen.has(m.value)) {
                errors.push({
                  path: `${here}.${key}[${j}].value`,
                  message: `Duplicate ${key.slice(0, -1)} value "${m.value}" in question ${q.id}. Values must be unique within ${key}`,
                });
              }
              seen.add(m.value);
            });
          }
        }
      }
      for (const slot of childSlots(item)) go(slot.items, `${here}.${slot.path}`, depth);
    });
  };
  sections.forEach((s, i) => go(s.items, `${basePath(i)}.items`, 0));
  return errors;
}

/** How deep questions (and, separately, groups and rows) may nest. */
const MAX_NESTING = 50;

/**
 * Refuses a raw document, Section or item nested deeper than `MAX_NESTING`. It does not recurse, so it
 * can guard the recursive schemas against a document that would overflow them.
 */
export function nestingError(root: unknown): FormError | undefined {
  const stack: { node: unknown; level: number; containers: number }[] = [
    { node: root, level: 1, containers: 0 },
  ];
  const push = (list: unknown, level: number, containers: number) => {
    if (Array.isArray(list)) for (const node of list) stack.push({ node, level, containers });
  };
  while (stack.length > 0) {
    const { node, level, containers } = stack.pop()!;
    if (typeof node !== "object" || node === null) continue;
    if (level > MAX_NESTING || containers > MAX_NESTING) {
      return {
        path: "sections",
        message: `Questions or items are nested more than ${MAX_NESTING} levels deep. Flatten the structure`,
      };
    }
    const { sections, items, columns, children } = node as Record<string, unknown>;
    push(sections, level, containers);
    push(items, level, containers + 1);
    // A row's columns are lists of items; a matrix's columns are plain objects with nothing inside.
    if (Array.isArray(columns)) push(columns.flat(), level, containers + 1);
    push(children, level + 1, containers);
  }
  return undefined;
}

/** Checks a document against the schema, then for duplicate ids and cross-field limits. Messages are written for an AI client. */
export function parseForm(json: unknown): ParseResult {
  const nested = nestingError(json);
  if (nested) return { ok: false, errors: [nested] };
  const r = Form.safeParse(json);
  if (!r.success) return { ok: false, errors: zodIssues(r.error) };
  const errors = [...duplicateIdErrors(r.data.sections), ...constraintErrors(r.data.sections)];
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, form: r.data };
}
