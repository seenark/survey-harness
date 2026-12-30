import fc from "fast-check";
import {
  answerSchema,
  Operation,
  parseForm,
  walkItems,
  walkQuestions,
  type Answers,
  type Form,
  type Question,
  type QuestionType,
  type Rename,
} from "../../src/index";

// Forms are valid by construction: specs hold abstract picks (numbers) that are resolved against
// what exists when the document is built, so shrinking a spec can never make it invalid.

const QUESTION_TYPES: readonly QuestionType[] = [
  "single_choice",
  "number",
  "text",
  "multi_choice",
  "consent",
  "dropdown",
  "rating",
  "nps",
  "datetime",
  "matrix",
  "ranking",
  "long_text",
  "email",
  "phone",
  "url",
  "signature",
  "file_upload",
];
/** Rename targets (`renamed_1`, `*_zz*`) are in none of these pools. */
const OPTION_VALUES = ["a", "b", "c", "ev_1", "constructor", "__proto__"];
const NUMBER_LITERALS = ["0", "1", "2", "-1", "1.5", "3", "10", "1e21"];
const STRING_LITERALS = ["a", "b", "1", "ก", "สวัสดี", "😀", "constructor", "__proto__", ""];
const DATE_LITERALS = ["2024-01-01", "2024-02-29", "2025-12-31", "12:30"];
const COMPARISONS = ["==", "!=", "<", "<=", ">", ">="] as const;

const at = <T>(list: readonly T[], pick: number): T => list[pick % list.length]!;
const nat = fc.nat({ max: 999 });
const rarely = fc.oneof(
  { weight: 3, arbitrary: fc.constant(false) },
  { weight: 1, arbitrary: fc.constant(true) },
);
const mostly = fc.oneof(
  { weight: 9, arbitrary: fc.constant(true) },
  { weight: 1, arbitrary: fc.constant(false) },
);
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined, freq: 2 });

// ---------------------------------------------------------------- Conditions and rules

type Leaf = {
  k: "cmp" | "in" | "has" | "pair" | "const";
  q: number;
  b: number;
  op: number;
  lit: number;
  flip: boolean;
};
type CondSpec =
  | Leaf
  | { k: "and"; a: CondSpec; b: CondSpec }
  | { k: "or"; a: CondSpec; b: CondSpec }
  | { k: "not"; a: CondSpec };

const leaf: fc.Arbitrary<Leaf> = fc.record({
  k: fc.constantFrom<Leaf["k"]>("cmp", "cmp", "cmp", "cmp", "in", "has", "pair", "const"),
  q: nat,
  b: nat,
  op: nat,
  lit: nat,
  flip: fc.boolean(),
});

const condition = (depth: number): fc.Arbitrary<CondSpec> => {
  if (depth === 0) return leaf;
  const inner = condition(depth - 1);
  return fc.oneof(
    { weight: 4, arbitrary: leaf },
    {
      weight: 1,
      arbitrary: fc.record({
        k: fc.constantFrom("and" as const, "or" as const),
        a: inner,
        b: inner,
      }),
    },
    { weight: 1, arbitrary: fc.record({ k: fc.constant("not" as const), a: inner }) },
  );
};

/** What a Condition may do with a question. */
type Ref = {
  id: string;
  kind: "number" | "text" | "date" | "choice" | "multi" | "bool" | "other";
  values: readonly string[];
};

function refOf(id: string, type: QuestionType, values: readonly string[]): Ref {
  switch (type) {
    case "number":
    case "rating":
    case "nps":
      return { id, kind: "number", values };
    case "text":
    case "long_text":
    case "email":
    case "phone":
    case "url":
      return { id, kind: "text", values };
    case "datetime":
      return { id, kind: "date", values };
    case "single_choice":
    case "dropdown":
      return { id, kind: "choice", values };
    case "multi_choice":
    case "ranking":
      return { id, kind: "multi", values };
    case "consent":
      return { id, kind: "bool", values };
    case "matrix":
    case "signature":
    case "file_upload":
      return { id, kind: "other", values };
  }
}

// Choice questions are only ever compared with their own option values by ==, != and `in`:
// anything else (ordering, another question, size) legitimately changes when an option is renamed.
function renderCondition(spec: CondSpec, refs: readonly Ref[]): string | undefined {
  if (spec.k === "and" || spec.k === "or") {
    const a = renderCondition(spec.a, refs);
    const b = renderCondition(spec.b, refs);
    return a && b ? `(${a}) ${spec.k === "and" ? "&&" : "||"} (${b})` : (a ?? b);
  }
  if (spec.k === "not") {
    const a = renderCondition(spec.a, refs);
    return a && `!(${a})`;
  }
  if (spec.k === "const") return spec.flip ? "true" : "false";
  if (refs.length === 0) return undefined;
  const r = at(refs, spec.q);
  const has = `has(${r.id})`;
  if (spec.k === "has" || r.kind === "other") return has;

  const literal = (pick: number): string => {
    if (r.kind === "number") return at(NUMBER_LITERALS, pick);
    if (r.kind === "choice" || r.kind === "multi") return JSON.stringify(at(r.values, pick));
    return JSON.stringify(at(r.kind === "date" ? DATE_LITERALS : STRING_LITERALS, pick));
  };

  if (spec.k === "pair") {
    const peers = refs.filter((p) => p.kind === r.kind);
    if (r.kind === "choice" || r.kind === "multi") return has;
    const ops = r.kind === "bool" ? COMPARISONS.slice(0, 2) : COMPARISONS;
    return `${r.id} ${at(ops, spec.op)} ${at(peers, spec.b).id}`;
  }
  if (r.kind === "bool") {
    return at([r.id, `!${r.id}`, `${r.id} == true`, `${r.id} != false`], spec.op);
  }
  if (r.kind === "multi") return `${literal(spec.lit)} in ${r.id}`;
  if (spec.k === "in") return `${r.id} in [${literal(spec.lit)}, ${literal(spec.b)}]`;
  const op = at(r.kind === "choice" ? COMPARISONS.slice(0, 2) : COMPARISONS, spec.op);
  return spec.flip ? `${literal(spec.lit)} ${op} ${r.id}` : `${r.id} ${op} ${literal(spec.lit)}`;
}

type RuleSpec = { k: "cond" | "sum" | "max" | "size" | "matches"; cond: CondSpec; a: Leaf };

const ruleSpec: fc.Arbitrary<RuleSpec> = fc.record({
  k: fc.constantFrom<RuleSpec["k"]>("cond", "cond", "sum", "max", "size", "matches"),
  cond: condition(1),
  a: leaf,
});

function renderRule(spec: RuleSpec, refs: readonly Ref[]): string | undefined {
  const { a } = spec;
  const op = at(COMPARISONS, a.op);
  const numbers = refs.filter((r) => r.kind === "number");
  if ((spec.k === "sum" || spec.k === "max") && numbers.length > 0) {
    const x = at(numbers, a.q).id;
    const y = at(numbers, a.b).id;
    const left = spec.k === "sum" ? `${x} + ${y}` : `max(${x}, ${y})`;
    return `${left} ${op} ${at(NUMBER_LITERALS, a.lit)}`;
  }
  const sized = refs.filter((r) => r.kind === "text" || r.kind === "multi");
  if (spec.k === "size" && sized.length > 0) return `size(${at(sized, a.q).id}) ${op} ${a.lit % 4}`;
  const texts = refs.filter((r) => r.kind === "text");
  if (spec.k === "matches" && texts.length > 0) return `${at(texts, a.q).id}.matches("^[aก]")`;
  return renderCondition(spec.cond, refs);
}

// ---------------------------------------------------------------- Form specs

type QuestionSpec = {
  type: number;
  show: CondSpec | undefined;
  required: boolean;
  requiredIf: CondSpec | undefined;
  values: string[];
  optionShow: (CondSpec | undefined)[];
  rules: RuleSpec[];
  a: number;
  b: number;
  children: QuestionSpec[];
};

type CellSpec = { k: "q"; q: QuestionSpec } | { k: "text" | "image"; show: CondSpec | undefined };
type ItemSpec =
  | CellSpec
  | { k: "group"; show: CondSpec | undefined; items: ItemSpec[] }
  | { k: "row"; show: CondSpec | undefined; columns: CellSpec[][] };
type SectionSpec = { show: CondSpec | undefined; items: ItemSpec[] };

const show = fc.option(condition(2), { nil: undefined, freq: 3 });

const questionSpec = (depth: number): fc.Arbitrary<QuestionSpec> =>
  fc.record({
    type: fc.nat({ max: QUESTION_TYPES.length - 1 }),
    show,
    required: rarely,
    requiredIf: maybe(condition(1)),
    values: fc.uniqueArray(fc.constantFrom(...OPTION_VALUES), { minLength: 1, maxLength: 4 }),
    optionShow: fc.array(maybe(condition(1)), { maxLength: 4 }),
    rules: fc.array(ruleSpec, { maxLength: 2 }),
    a: nat,
    b: nat,
    children: depth === 0 ? fc.constant([]) : fc.array(questionSpec(depth - 1), { maxLength: 2 }),
  });

const cellSpec: fc.Arbitrary<CellSpec> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ k: fc.constant("q" as const), q: questionSpec(1) }) },
  {
    weight: 1,
    arbitrary: fc.record({ k: fc.constantFrom("text" as const, "image" as const), show }),
  },
);

const itemSpec = (depth: number): fc.Arbitrary<ItemSpec> => {
  if (depth === 0) return cellSpec;
  return fc.oneof(
    { weight: 8, arbitrary: cellSpec },
    {
      weight: 1,
      arbitrary: fc.record({
        k: fc.constant("group" as const),
        show,
        items: fc.array(itemSpec(depth - 1), { maxLength: 3 }),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        k: fc.constant("row" as const),
        show,
        columns: fc.array(fc.array(cellSpec, { maxLength: 1 }), { minLength: 2, maxLength: 3 }),
      }),
    },
  );
};

const sectionSpec = (items: number): fc.Arbitrary<SectionSpec> =>
  fc.record({ show, items: fc.array(itemSpec(2), { maxLength: items }) });

// ---------------------------------------------------------------- Building documents

function typeFields(type: QuestionType, spec: QuestionSpec, options: object[]): object {
  const { a, b, values } = spec;
  switch (type) {
    case "number":
      return {
        ...at([{}, { min: 0 }, { max: 10 }, { min: -1, max: 100 }], a),
        ...at([{}, { decimals: 0 }, { decimals: 2 }], b),
      };
    case "datetime":
      return {
        mode: at(["date", "time", "datetime"], a),
        ...at([{}, { minDate: "2024-01-01", maxDate: "2025-12-31" }], b),
      };
    case "single_choice":
    case "dropdown":
    case "ranking":
      return { options };
    case "multi_choice": {
      const min = a % Math.min(3, values.length + 1);
      return {
        options,
        ...(min > 0 && { minSelections: min }),
        ...(b % 2 === 0 && { maxSelections: Math.max(1, min) }),
      };
    }
    case "rating":
      return { scale: 3 + (a % 8) };
    case "matrix":
      return {
        rows: values.map((value) => ({ value, label: value })),
        columns: [
          { value: "x", label: "x" },
          { value: "y", label: "ไม่ใช่" },
        ],
      };
    case "consent":
      return { label: "ยินยอม" };
    case "file_upload":
      return { allowedTypes: [".pdf"], maxSizeMb: 5, maxFiles: 1 + (a % 3) };
    default:
      return {};
  }
}

/** Turns specs into plain documents, registering questions in document order. */
function builder(refs: Ref[], suffix: string, ids: string[]) {
  let n = 0;
  const later: (() => void)[] = [];
  const id = (prefix: string) => {
    const next = `${prefix}_${suffix}${++n}`;
    ids.push(next);
    return next;
  };
  const gate = (spec: CondSpec | undefined) => {
    const source = spec && renderCondition(spec, refs);
    return source === undefined ? {} : { show_if: source };
  };

  const question = (spec: QuestionSpec): object => {
    const type = at(QUESTION_TYPES, spec.type);
    const qid = id("q");
    const shown = gate(spec.show);
    const requiredIf = spec.requiredIf && renderCondition(spec.requiredIf, refs);
    const options = spec.values.map((value, i) => ({
      value,
      label: `ตัวเลือก ${value}`,
      ...gate(spec.optionShow[i]),
    }));
    const doc: Record<string, unknown> = {
      id: qid,
      type,
      title: `คำถาม ${qid}`,
      ...shown,
      ...(spec.required && { required: true }),
      ...(requiredIf !== undefined && { required_if: requiredIf }),
      ...typeFields(type, spec, options),
    };
    refs.push(refOf(qid, type, spec.values));
    // Rules may read any question, so they are written once all exist.
    later.push(() => {
      const validations = spec.rules.flatMap((rule) => {
        const source = renderRule(rule, rule.a.flip ? refs.filter((r) => r.id === qid) : refs);
        return source === undefined ? [] : [{ rule: source, message: "ไม่ผ่าน" }];
      });
      if (validations.length > 0) doc.validations = validations;
    });
    if (spec.children.length > 0) doc.children = spec.children.map(question);
    return doc;
  };

  const item = (spec: ItemSpec): object => {
    switch (spec.k) {
      case "q":
        return question(spec.q);
      case "text":
        return { type: "text_block", id: id("t"), body: "**หมายเหตุ** 😀", ...gate(spec.show) };
      case "image":
        return { type: "image", id: id("i"), image: "img_1", alt: "", ...gate(spec.show) };
      case "group": {
        const head = { type: "group", id: id("g"), title: "กลุ่ม", ...gate(spec.show) };
        return { ...head, items: spec.items.map(item) };
      }
      case "row": {
        const head = { type: "row", id: id("r"), ...gate(spec.show) };
        return { ...head, columns: spec.columns.map((column) => column.map(item)) };
      }
    }
  };

  const section = (spec: SectionSpec): object => {
    const head = { id: id("s"), title: "ส่วน", ...gate(spec.show) };
    return { ...head, items: spec.items.map(item) };
  };

  return { item, section, finish: () => later.forEach((write) => write()) };
}

export function load(json: unknown): Form {
  const parsed = parseForm(json);
  if (!parsed.ok) throw new Error(`not a Form: ${JSON.stringify(parsed.errors)}`);
  return parsed.form;
}

export function formArb(size: { sections: number; items: number }): fc.Arbitrary<Form> {
  return fc
    .record({
      sections: fc.array(sectionSpec(size.items), { minLength: 1, maxLength: size.sections }),
      layout: maybe(fc.constantFrom("scroll", "paged")),
      language: maybe(fc.constantFrom("th", "en")),
    })
    .map(({ sections, layout, language }) => {
      const build = builder([], "", []);
      const docs = sections.map(build.section);
      build.finish();
      return load({
        schemaVersion: 1,
        title: "แบบฟอร์ม",
        ...(layout && { layout }),
        ...(language && { language }),
        images: [{ id: "img_1", fileId: "file_000001", width: 10, height: 10 }],
        sections: docs,
      });
    });
}

// ---------------------------------------------------------------- Answers

const NUMBERS = [
  0,
  1,
  2,
  3,
  10,
  -1,
  1.5,
  0.5,
  1.25,
  2.5,
  5,
  9,
  11,
  100,
  101,
  -0.5,
  1e21,
  Number.MAX_SAFE_INTEGER + 2,
  -1e308,
];
const TEXTS = [...STRING_LITERALS, "a0", "aa", "ข้อความ 👩‍👩‍👧"];
const DATES = ["2023-12-31", "2024-01-01", "2024-02-29", "2025-12-31", "2026-01-01"];
const TIMES = ["00:00", "12:30", "23:59"];
const JUNK: readonly unknown[] = [
  "",
  "x".repeat(2_001),
  "a\u0000b",
  "\ud800",
  "__proto__",
  "constructor",
  "zz_absent",
  "2023-02-29",
  NaN,
  Infinity,
  -0,
  1e308,
  true,
  null,
  [],
  ["__proto__"],
  ["a", "a"],
  {},
  { constructor: "x" },
  Object.fromEntries([["__proto__", "x"]]),
];

export type AnswerPick = { present: boolean; fit: boolean; n: number; m: number };

export const picksArb = fc.array(fc.record({ present: mostly, fit: mostly, n: nat, m: nat }), {
  maxLength: 24,
});

function candidates(q: Question, { n, m }: AnswerPick): readonly unknown[] {
  switch (q.type) {
    case "text":
    case "long_text":
      return TEXTS;
    case "email":
      return ["a@b.co", "ก@ข.th"];
    case "phone":
      return ["+66812345678", "02-123-4567"];
    case "url":
      return ["https://a.co", "http://ก.ไทย/😀"];
    case "number":
    case "rating":
    case "nps":
      return NUMBERS;
    case "datetime":
      if (q.mode === "date") return DATES;
      if (q.mode === "time") return TIMES;
      return DATES.map((d) => `${d}T${at(TIMES, m)}`);
    case "single_choice":
    case "dropdown":
      return q.options.map((o) => o.value);
    case "multi_choice":
    case "ranking": {
      const values = q.options.map((o) => o.value);
      const some = values.filter((_, i) => (n >> i) & 1);
      const min = q.type === "multi_choice" ? (q.minSelections ?? 1) : 1;
      return [some, values.slice(0, Math.max(1, min)), values];
    }
    case "matrix": {
      const full = q.rows.map((r, i) => [r.value, at(q.columns, m + i).value]);
      return [
        Object.fromEntries(full),
        Object.fromEntries(full),
        Object.fromEntries(full.slice(0, n % (full.length + 1))),
      ];
    }
    case "consent":
      return [true, false];
    case "signature":
      return ["data:image/png;base64,AAAA", "file_000001"];
    case "file_upload":
      return [["file_000001"], ["file_000001", "file_000002"]];
  }
}

/** Answers for `form`; the i-th question takes `picks[i % picks.length]`. */
export function answersFor(form: Form, picks: readonly AnswerPick[]): Answers {
  const entries: [string, unknown][] = [];
  let i = 0;
  walkQuestions(form, (q) => {
    if (picks.length === 0) return;
    const pick = at(picks, i++);
    if (!pick.present) return;
    if (!pick.fit) {
      entries.push([q.id, at(JUNK, pick.n)]);
      return;
    }
    const schema = answerSchema(q);
    const fitting = candidates(q, pick).filter((v) => schema.safeParse(v).success);
    if (fitting.length > 0) entries.push([q.id, at(fitting, pick.n)]);
  });
  const first = picks[0];
  if (first && first.m % 5 === 0) {
    entries.push([at(["__proto__", "constructor", "q_ghost"], first.n), "a"]);
  }
  return Object.fromEntries(entries) as Answers;
}

// ---------------------------------------------------------------- Operations

type Targets = { sections: string[]; items: string[]; questions: Question[] };

function targetsOf(form: Form): Targets {
  const out: Targets = { sections: form.sections.map((s) => s.id), items: [], questions: [] };
  walkItems(form, (item) => out.items.push(item.id));
  walkQuestions(form, (q) => out.questions.push(q));
  return out;
}

export type RenameSpec = { option: boolean; target: number };
export const renameArb: fc.Arbitrary<RenameSpec> = fc.record({ option: fc.boolean(), target: nat });

/** A rename that must be accepted: an existing id or option value to an unused one. */
export function renameFor(form: Form, spec: RenameSpec): Rename {
  const { sections, items, questions } = targetsOf(form);
  const options = questions.flatMap((q) =>
    "options" in q ? q.options.map((o) => ({ questionId: q.id, from: o.value })) : [],
  );
  if (spec.option && options.length > 0) return { ...at(options, spec.target), to: "renamed_1" };
  const from = at([...sections, ...items], spec.target);
  return { from, to: `${from.slice(0, from.indexOf("_"))}_zz1` };
}

type OpSpec = {
  type: number;
  target: number;
  other: number;
  v: number;
  flag: boolean;
  cond: CondSpec;
  rules: RuleSpec[];
  item: ItemSpec;
};

const opSpec: fc.Arbitrary<OpSpec> = fc.record({
  type: fc.nat({ max: 7 }),
  target: nat,
  other: nat,
  v: nat,
  flag: fc.boolean(),
  cond: condition(2),
  rules: fc.array(ruleSpec, { maxLength: 2 }),
  item: itemSpec(1),
});
export const opSpecsArb = fc.array(opSpec, { minLength: 1, maxLength: 5 });

const JUNK_IDS = ["q_missing", "__proto__", "constructor", "", "q_", "s_1"];
const BLANKS = ["  ", " ", "\t\n", ""];

/** Operations against `form`: mostly valid, some not. Those the Operation schema refuses are left out. */
export function operationsFor(form: Form, specs: readonly OpSpec[]): Operation[] {
  const { sections, items, questions } = targetsOf(form);
  const refs = questions.map((q) =>
    refOf(q.id, q.type, "options" in q ? q.options.map((o) => o.value) : []),
  );
  const questionIds = questions.map((q) => q.id);
  const ids = [...sections, ...items];
  return specs.flatMap((spec, index) => {
    const { target, other, v, flag } = spec;
    const pickId = (pool: readonly string[], pick: number) =>
      v % 9 === 0 || pool.length === 0 ? at(JUNK_IDS, pick) : at(pool, pick);
    const id = pickId(ids, target);
    const questionId = pickId(questionIds, target);
    const added: string[] = [];
    const build = builder([...refs], `n${index}_`, added);
    const source = () =>
      v % 13 === 0
        ? at(["q_1 ==", "q_none == 1", "1 +", "size(q_1) > 1", "  "], other)
        : (renderCondition(spec.cond, refs) ?? "true");

    const raw = ((): object => {
      switch (spec.type) {
        case 0: {
          const isSection = v % 5 === 0;
          const doc = (
            isSection
              ? build.section({ show: undefined, items: [spec.item] })
              : build.item(spec.item)
          ) as Record<string, unknown>;
          build.finish();
          if (v % 7 === 0) doc.title = at(BLANKS, other);
          if (v % 11 === 0) doc.id = at(ids, other);
          ids.push(...added);
          return {
            type: "add_item",
            ...(!isSection && { parentId: pickId(ids, target) }),
            ...(flag && { column: other % 4 }),
            ...(v % 3 === 0 && { index: other % 4 }),
            item: doc,
          };
        }
        case 1:
          return {
            type: "update_item",
            id,
            patch: at<Record<string, unknown>>(
              [
                { title: "ใหม่" },
                { title: at(BLANKS, other) },
                { label: at(BLANKS, other) },
                { required: flag },
                { show_if: source() },
                { show_if: null, required_if: null },
                { options: [{ value: "a", label: "a" }] },
                {
                  options: [
                    { value: "a", label: at(BLANKS, other) },
                    { value: at(["a", "__proto__", "B"], other), label: "b" },
                  ],
                },
                { rows: [{ value: "__proto__", label: "r" }] },
                { type: at(QUESTION_TYPES, other), options: null },
                { id: "q_other" },
                { min: 5, max: 1 },
                { validations: [{ rule: source(), message: "m" }] },
                JSON.parse('{"__proto__":1}') as Record<string, unknown>,
              ],
              v,
            ),
          };
        case 2:
          return {
            type: "move_item",
            id,
            ...(v % 6 !== 0 && { newParentId: pickId(ids, other) }),
            ...(flag && { column: other % 4 }),
            ...(v % 3 === 0 && { index: other % 4 }),
          };
        case 3:
          return { type: "delete_item", id, force: flag };
        case 4: {
          const q = questions.length > 0 ? at(questions, target) : undefined;
          if (flag && q && "options" in q) {
            const from = at(q.options, other).value;
            const to = at(["renamed_1", "__proto__", "Bad Value", from, q.options[0]!.value], v);
            return { type: "rename_id", questionId: q.id, from, to };
          }
          const prefix = id.slice(0, id.indexOf("_"));
          const to = at([`${prefix}_zz${index}`, id, at(ids, other), "__proto__", "zz"], v % 7);
          ids.push(to);
          return { type: "rename_id", from: id, to };
        }
        case 5:
          return {
            type: "set_condition",
            id,
            field: flag ? "show_if" : "required_if",
            ...(v % 4 === 0 && { optionValue: at(OPTION_VALUES, other) }),
            condition: v % 5 === 0 ? null : source(),
          };
        case 6: {
          const validations = spec.rules.map((rule) => ({
            rule: renderRule(rule, refs) ?? source(),
            message: "ไม่ผ่าน",
          }));
          return {
            type: "set_validations",
            questionId,
            validations: v % 5 === 0 ? null : validations,
          };
        }
        default:
          return {
            type: "set_form",
            ...at<object>(
              [
                { title: "ชื่อใหม่ 😀" },
                { title: at(BLANKS, other) },
                { welcome: { title: at(BLANKS, other) } },
                { ending: { title: "ขอบคุณ" } },
                { welcome: null, ending: null },
                { layout: "paged", language: null },
                { theme: { roundness: "large" } },
                { theme: null },
              ],
              v,
            ),
          };
      }
    })();
    const parsed = Operation.safeParse(raw);
    return parsed.success ? [parsed.data] : [];
  });
}

// ---------------------------------------------------------------- Raw JSON

const replacement: fc.Arbitrary<unknown> = fc.oneof(
  fc.jsonValue({ maxDepth: 2 }),
  fc.constantFrom<unknown>(
    "__proto__",
    "q_1",
    "s_1",
    "a == ",
    "  ",
    "\ud800",
    1e308,
    -1,
    [],
    {},
    null,
  ),
);

function mutate(doc: unknown, path: readonly number[], value: unknown, extraKey: boolean): unknown {
  if (typeof doc !== "object" || doc === null) return value;
  const node = doc as Record<string, unknown>;
  const keys = Object.keys(node);
  const [pick, ...rest] = path;
  if (pick === undefined || keys.length === 0) return value;
  const key = extraKey && rest.length === 0 ? "__proto__" : at(keys, pick);
  // defineProperty so that `__proto__` becomes an own key, as JSON.parse would make it.
  Object.defineProperty(node, key, {
    value: mutate(node[key], rest, value, extraKey),
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return node;
}

function deeplyNested(levels: number): unknown {
  let items: unknown[] = [];
  for (let i = 0; i < levels; i++) {
    items = [{ type: "group", id: `g_${i}`, title: "g", items }];
  }
  return { schemaVersion: 1, title: "t", sections: [{ id: "s_1", title: "s", items }] };
}

export const rawJsonArb: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 2, arbitrary: fc.jsonValue() },
  {
    weight: 6,
    arbitrary: fc
      .record({
        form: formArb({ sections: 2, items: 3 }),
        path: fc.array(nat, { minLength: 1, maxLength: 8 }),
        value: replacement,
        extraKey: rarely,
      })
      .map(({ form, path, value, extraKey }) =>
        mutate(structuredClone(form), path, value, extraKey),
      ),
  },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 20_000 }).map(deeplyNested) },
);
