import { walkItems, type Form } from "@coforms/engine";
import fc from "fast-check";

import { TEXT_FIELDS, type TextEdit } from "../domain/text-edit";

const at = <T>(list: readonly T[], pick: number): T => list[pick % list.length]!;
const nat = fc.nat({ max: 999 });
const objectOf = (entries: [string, unknown][]): Record<string, unknown> =>
  Object.fromEntries(entries);

/** Broken characters, prototype names, Thai, emoji and injection-shaped text. */
export const hostileString: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    "",
    "  ",
    "a\u0000b",
    "\u0000",
    "\ud800",
    "x\udc00",
    "__proto__",
    "constructor",
    "toString",
    "ข้อความ 👩‍👩‍👧",
    "a' OR '1'='1",
    "%00",
    "../..",
    "x".repeat(5_000),
  ),
  fc.fullUnicodeString({ maxLength: 12 }),
);

// ---------------------------------------------------------------- Rule 5: answers

const answerValue: fc.Arbitrary<unknown> = fc.oneof(
  hostileString,
  fc.jsonValue({ maxDepth: 3 }),
  fc.array(hostileString, { maxLength: 4 }),
  fc.array(fc.tuple(hostileString, hostileString), { maxLength: 3 }).map(objectOf),
);

/** Answers keyed mostly by `ids`, some with a broken character inside, the rest unknown. */
export const answersArb = (ids: readonly string[]): fc.Arbitrary<Record<string, unknown>> => {
  const known = fc.constantFrom(...ids);
  const key = fc.oneof(
    { weight: 6, arbitrary: known },
    {
      weight: 2,
      arbitrary: fc
        .tuple(known, fc.constantFrom("\u0000", "\ud800", "\udc00"), nat)
        .map(([id, broken, n]) => id.slice(0, n % id.length) + broken + id.slice(n % id.length)),
    },
    { weight: 1, arbitrary: hostileString },
  );
  return fc.array(fc.tuple(key, answerValue), { maxLength: 12 }).map(objectOf);
};

// ---------------------------------------------------------------- Rule 6: request bodies

/** JSON source text put into a body; not all of it is valid JSON. */
const literal: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.constantFrom(
      "null",
      "true",
      "-1",
      "0",
      "0.5",
      "3000000000",
      "9007199254740993",
      "1e308",
      "1e999",
      "-1e999",
      "[]",
      "{}",
      "[null]",
      '{"__proto__":{"a":1}}',
      '{"constructor":{"prototype":1}}',
      '{"$type":"Json","value":1}',
      "NaN",
      "'a'",
      "{",
      "[1,",
      '"',
    ),
  },
  { weight: 4, arbitrary: hostileString.map((s) => JSON.stringify(s)) },
  { weight: 2, arbitrary: fc.jsonValue({ maxDepth: 2 }).map((v) => JSON.stringify(v)) },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.constantFrom(60, 300, 5_000, 200_000), fc.boolean())
      .map(([depth, object]) =>
        object
          ? `${'{"a":'.repeat(depth)}1${"}".repeat(depth)}`
          : "[".repeat(depth) + "]".repeat(depth),
      ),
  },
);

/** One place of a valid body replaced by `literal`; an empty `path` replaces the whole body. */
export type Mutation = { path: number[]; literal: string };

export const mutationArb: fc.Arbitrary<Mutation | undefined> = fc.option(
  fc.record({ path: fc.array(nat, { maxLength: 5 }), literal }),
  { nil: undefined, freq: 4 },
);

const MARK = "@@mutated@@";

export function bodyText(template: unknown, mutation: Mutation | undefined): string {
  if (!mutation) return JSON.stringify(template) ?? "";
  const root = { body: structuredClone(template) };
  let node: Record<string, unknown> = root;
  let key = "body";
  for (const pick of mutation.path) {
    const next = node[key];
    if (typeof next !== "object" || next === null) break;
    const keys = Object.keys(next);
    if (keys.length === 0) break;
    node = next as Record<string, unknown>;
    key = at(keys, pick);
  }
  node[key] = MARK;
  return JSON.stringify(root.body).replace(JSON.stringify(MARK), () => mutation.literal);
}

/** A raw piece of a URL path or query, already in the form it is sent. */
export const urlPart: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    "%00",
    "a%00b",
    "%",
    "%zz",
    "%25",
    "%ED%A0%80",
    "%2F",
    "__proto__",
    "constructor",
    "-1",
    "0",
    "1.5",
    "3000000000",
    "9007199254740993",
    "1e999",
    "NaN",
    "a'%20OR%201=1",
    "x".repeat(3_000),
    "0000-01-01T00:00:00Z_a",
    "9999-99-99T99:99:99Z_a",
    "2024-01-01T00:00:00Z_%00",
  ),
  hostileString.map((s) => encodeURIComponent(s.toWellFormed())),
);

// ---------------------------------------------------------------- Rule 1: text edits

export type EditSpec = {
  target: number;
  field: number;
  option: number;
  value: string;
  stale: boolean;
};

export const editSpecsArb: fc.Arbitrary<EditSpec[]> = fc.array(
  fc.record({
    target: nat,
    field: nat,
    option: nat,
    value: fc.oneof(hostileString, fc.constant("ใหม่")),
    stale: fc.nat({ max: 9 }).map((n) => n === 0),
  }),
  { minLength: 1, maxLength: 4 },
);

/** Text edits against `form`; most name an existing text and start from what it holds. */
export function textEditsFor(form: Form, specs: readonly EditSpec[]): TextEdit[] {
  const targets: { id: string; node: object }[] = [{ id: "form", node: form }];
  for (const s of form.sections) targets.push({ id: s.id, node: s });
  walkItems(form, (item) => targets.push({ id: item.id, node: item }));
  return specs.map((spec) => {
    const { id, node } = at(targets, spec.target);
    const options =
      "options" in node ? (node.options as { value: string; label: string }[]) : undefined;
    const fields = Object.keys(node).filter((k) => (TEXT_FIELDS as readonly string[]).includes(k));
    if (options) fields.push("option");
    if (id === "form") fields.push("welcome.title", "ending.body");
    const field = spec.field % 9 === 0 ? at(TEXT_FIELDS, spec.option) : at(fields, spec.field);
    const option = options && at(options, spec.option);
    const current =
      field === "option"
        ? option?.label
        : field === "welcome.title"
          ? (form.welcome?.title ?? form.title)
          : (node as Record<string, unknown>)[field ?? ""];
    return {
      id: spec.field % 11 === 0 ? "q_missing" : id,
      field: field ?? "title",
      ...(field === "option" && option ? { optionValue: option.value } : {}),
      from: !spec.stale && typeof current === "string" ? current : "",
      value: spec.value,
    };
  });
}
