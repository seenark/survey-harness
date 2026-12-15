import type { Form } from "./schema";

/**
 * Keys that only change how a Form reads and looks, never which answers are valid.
 * Each name is unambiguous across the schema: it never carries answer-affecting meaning on another node type.
 * Every key NOT listed here must be equal, so a field added to the schema later blocks the move until it is listed.
 */
const PRESENTATION_KEYS: Readonly<Record<string, true>> = {
  title: true, // Form, Section, question, Group
  description: true, // question
  label: true, // option, matrix row and column, consent
  placeholder: true, // text-like questions
  message: true, // Validation rule (its `rule` expression stays)
  body: true, // Text block, Group
  style: true, // Text block
  caption: true, // image item
  alt: true, // image item
  size: true, // image item
  image: true, // image item's library image, option image
  align: true, // items
  widths: true, // row
  valign: true, // row
};

/** Keys of the Form document itself that are presentation as a whole. */
const PRESENTATION_FORM_KEYS: Readonly<Record<string, true>> = {
  theme: true,
  logo: true,
  cover: true,
  welcome: true,
  ending: true,
  images: true,
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Keys of `o` that take part in the comparison. Absent and `undefined` are the same. */
function significantKeys(o: Record<string, unknown>, isRoot: boolean): string[] {
  return Object.keys(o).filter(
    (k) =>
      o[k] !== undefined &&
      !Object.hasOwn(PRESENTATION_KEYS, k) &&
      !(isRoot && Object.hasOwn(PRESENTATION_FORM_KEYS, k)),
  );
}

function sameCore(a: unknown, b: unknown, isRoot: boolean): boolean {
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameCore(v, b[i], false));
  }
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const ka = significantKeys(a, isRoot);
    const kb = significantKeys(b, isRoot);
    return (
      ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && sameCore(a[k], b[k], false))
    );
  }
  return Object.is(a, b);
}

/**
 * Whether `newer` is a Compatible Version of `older`: the two differ only in presentation
 * (wording, layout, branding), with the same questions, Sections, Groups, answer choices,
 * Conditions and Validation rule expressions. Compares the documents as stored.
 */
export function isCompatibleVersion(older: Form, newer: Form): boolean {
  return sameCore(older, newer, true);
}
