import { describe, expect, test } from "bun:test";
import {
  answerKind,
  answerSchema,
  parseForm,
  simulate,
  type Form,
  type Question,
} from "../src/index";

const opts = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "c", label: "C", show_if: "has(q_gate)" },
];
const base = { id: "q_x", title: "X" };

const form = (...items: unknown[]) =>
  ({ schemaVersion: 1, title: "T", sections: [{ id: "s_a", title: "A", items }] }) as unknown;
const load = (...items: unknown[]): Form => {
  const r = parseForm(form(...items));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const question = (def: object): Question =>
  load({ ...base, ...def }).sections[0]!.items[0]! as Question;

type Case = {
  def: object;
  kind: string;
  good: unknown[];
  bad: unknown[];
};

const cases: Record<string, Case> = {
  text: { def: { type: "text" }, kind: "string", good: ["hi"], bad: [1, "x".repeat(2001)] },
  long_text: {
    def: { type: "long_text" },
    kind: "string",
    good: ["x".repeat(5000)],
    bad: [[], "x".repeat(20_001)],
  },
  number: {
    def: { type: "number", min: 1, max: 10, decimals: 0 },
    kind: "number",
    good: [1, 10, 5],
    bad: ["5", 0, 11, 2.5, Number.NaN],
  },
  email: {
    def: { type: "email" },
    kind: "string",
    good: ["a@b.co"],
    bad: ["nope", "a@b", "a b@c.de", 3],
  },
  phone: {
    def: { type: "phone" },
    kind: "string",
    good: ["+66 81 234 5678", "(02) 123-4567"],
    bad: ["abc", "123", "+1234567890123456789"],
  },
  datetime_default: {
    def: { type: "datetime" },
    kind: "string",
    good: ["2026-03-04T10:30", "2026-03-04T10:30:00Z", "2026-03-04T10:30+07:00"],
    bad: ["2026-03-04", "10:30", "2026-02-30T10:30", "garbage"],
  },
  datetime_date: {
    def: { type: "datetime", mode: "date" },
    kind: "string",
    good: ["2026-03-04", "2028-02-29"],
    bad: ["2026-02-29", "2026-13-01", "2026-03-04T10:30"],
  },
  datetime_time: {
    def: { type: "datetime", mode: "time" },
    kind: "string",
    good: ["09:05", "23:59:59"],
    bad: ["24:00", "9:05", "2026-03-04"],
  },
  single_choice: {
    def: { type: "single_choice", options: opts },
    kind: "string",
    good: ["a"],
    bad: ["z", ["a"], 1],
  },
  dropdown: {
    def: { type: "dropdown", options: opts },
    kind: "string",
    good: ["b"],
    bad: ["z", ["b"]],
  },
  multi_choice: {
    def: { type: "multi_choice", options: opts, minSelections: 1, maxSelections: 2 },
    kind: "list",
    good: [["a"], ["a", "b"]],
    bad: [[], ["a", "b", "c"], ["z"], ["a", "a"], "a"],
  },
  ranking: {
    def: { type: "ranking", options: opts },
    kind: "list",
    good: [
      ["b", "a"],
      ["c", "b", "a"],
    ],
    bad: [[], ["a", "a"], ["q"], "a"],
  },
  rating_default: {
    def: { type: "rating" },
    kind: "number",
    good: [1, 5],
    bad: [0, 6, 2.5, "3"],
  },
  rating_scale: {
    def: { type: "rating", scale: 10 },
    kind: "number",
    good: [1, 10],
    bad: [11, 0],
  },
  nps: { def: { type: "nps" }, kind: "number", good: [0, 10, 7], bad: [-1, 11, 7.5, "7"] },
  matrix: {
    def: {
      type: "matrix",
      rows: [
        { value: "speed", label: "Speed" },
        { value: "price", label: "Price" },
      ],
      columns: [
        { value: "bad", label: "Bad" },
        { value: "good", label: "Good" },
      ],
    },
    kind: "map",
    good: [{ speed: "good" }, { speed: "good", price: "bad" }],
    bad: [{ nope: "good" }, { speed: "meh" }, "good", ["speed"]],
  },
  consent: {
    def: { type: "consent", label: "I agree" },
    kind: "bool",
    good: [true, false],
    bad: ["true", 1],
  },
  signature: {
    def: { type: "signature" },
    kind: "string",
    good: [
      "data:image/png;base64,iVBORw0KGgo=",
      "file_abc123",
      `data:image/png;base64,${"A".repeat(300_000 - "data:image/png;base64,".length)}`,
    ],
    bad: [
      "hello world",
      "data:text/html;base64,AAAA",
      "",
      `data:image/png;base64,${"A".repeat(300_000)}`,
    ],
  },
  file_upload: {
    def: { type: "file_upload", allowedTypes: ["image/png"], maxSizeMb: 5, maxFiles: 2 },
    kind: "list",
    good: [["file_aaaaaa"], ["file_aaaaaa", "file_bbbbbb"]],
    bad: [
      [],
      ["file_aaaaaa", "file_bbbbbb", "file_cccccc"],
      ["x"],
      ["file_aaaaaa", "file_aaaaaa"],
      "file_aaaaaa",
    ],
  },
};

describe("question types: parse, answerKind and answer validation", () => {
  for (const [name, c] of Object.entries(cases)) {
    test(name, () => {
      const q = question(c.def);
      expect(answerKind(q)).toBe(c.kind as never);
      const schema = answerSchema(q);
      for (const v of c.good)
        expect(schema.safeParse(v).success, `good ${JSON.stringify(v)}`).toBe(true);
      for (const v of c.bad)
        expect(schema.safeParse(v).success, `bad ${JSON.stringify(v)}`).toBe(false);
    });
  }
});

describe("question types: schema rules", () => {
  const errorsOf = (...items: unknown[]) => {
    const r = parseForm(form(...items));
    return r.ok ? [] : r.errors;
  };

  test("file_upload without limits names exactly which field to add", () => {
    const full = {
      ...base,
      type: "file_upload",
      allowedTypes: ["image/png"],
      maxSizeMb: 5,
      maxFiles: 2,
    };
    expect(errorsOf(full)).toEqual([]);
    for (const field of ["allowedTypes", "maxSizeMb", "maxFiles"]) {
      const { [field]: _omit, ...rest } = full as Record<string, unknown>;
      const errs = errorsOf(rest);
      expect(errs.length).toBe(1);
      expect(errs[0]!.path).toBe(`sections[0].items[0].${field}`);
      expect(errs[0]!.message).toContain(`Add "${field}"`);
    }
  });

  test("file_upload limits are bounded", () => {
    const f = (extra: object) => ({
      ...base,
      type: "file_upload",
      allowedTypes: ["image/png"],
      maxSizeMb: 5,
      maxFiles: 2,
      ...extra,
    });
    expect(errorsOf(f({ allowedTypes: [] })).length).toBe(1);
    expect(errorsOf(f({ allowedTypes: ["png"] })).length).toBe(1);
    expect(errorsOf(f({ allowedTypes: [".pdf", "image/*"] }))).toEqual([]);
    expect(errorsOf(f({ maxSizeMb: 0 })).length).toBe(1);
    expect(errorsOf(f({ maxSizeMb: 25 }))).toEqual([]);
    expect(errorsOf(f({ maxSizeMb: 26 })).length).toBe(1);
    expect(errorsOf(f({ maxFiles: 0 })).length).toBe(1);
    expect(errorsOf(f({ maxFiles: 10 }))).toEqual([]);
    expect(errorsOf(f({ maxFiles: 11 })).length).toBe(1);
  });

  test("rating scale 3..10 only; nps and rating take no options", () => {
    expect(errorsOf({ ...base, type: "rating", scale: 2 }).length).toBe(1);
    expect(errorsOf({ ...base, type: "rating", scale: 11 }).length).toBe(1);
    expect(errorsOf({ ...base, type: "rating", scale: 3 })).toEqual([]);
    expect(errorsOf({ ...base, type: "nps", scale: 5 }).length).toBe(1);
  });

  test("cross-field limits: min <= max for number and multi_choice", () => {
    expect(errorsOf({ ...base, type: "number", min: 5, max: 1 })[0]!.message).toContain("min");
    const multi = { ...base, type: "multi_choice", options: opts };
    expect(errorsOf({ ...multi, minSelections: 3, maxSelections: 1 }).length).toBe(1);
    expect(errorsOf({ ...multi, minSelections: 4 }).length).toBe(1);
  });

  test("matrix needs rows and columns with unique values", () => {
    const item = (value: string) => ({ value, label: value });
    expect(errorsOf({ ...base, type: "matrix", rows: [], columns: [item("a")] }).length).toBe(1);
    const dup = errorsOf({
      ...base,
      type: "matrix",
      rows: [item("a"), item("a")],
      columns: [item("b")],
    });
    expect(dup[0]!.message).toContain("Duplicate row");
  });

  test("hex colors, consent label, datetime mode are validated", () => {
    expect(errorsOf({ ...base, type: "consent" }).length).toBe(1);
    expect(errorsOf({ ...base, type: "datetime", mode: "year" }).length).toBe(1);
  });

  test("option show_if works on multi_choice, dropdown and ranking", () => {
    for (const type of ["multi_choice", "dropdown", "ranking"]) {
      expect(errorsOf({ ...base, type, options: opts })).toEqual([]);
    }
  });

  test("duplicate option values are rejected on every option type", () => {
    const dup = [
      { value: "a", label: "A" },
      { value: "a", label: "A2" },
    ];
    for (const type of ["multi_choice", "dropdown", "ranking"]) {
      expect(errorsOf({ ...base, type, options: dup })[0]!.message).toContain("Duplicate option");
    }
  });
});

describe("question types: simulate", () => {
  test("option show_if filters options for multi_choice, dropdown and ranking", () => {
    for (const type of ["multi_choice", "dropdown", "ranking"]) {
      const f = load(
        { id: "q_gate", type: "text", title: "g" },
        { id: "q_pick", type, title: "p", options: opts },
      );
      expect(simulate(f, {}).visibleOptions.q_pick).toEqual(["a", "b"]);
      expect(simulate(f, { q_gate: "yes" }).visibleOptions.q_pick).toEqual(["a", "b", "c"]);
    }
  });

  test("Conditions read each answer kind", () => {
    const f = load(
      { id: "q_multi", type: "multi_choice", title: "m", options: opts },
      { id: "q_in", type: "text", title: "t", show_if: "'b' in q_multi" },
      { id: "q_nps", type: "nps", title: "n" },
      { id: "q_promoter", type: "text", title: "t", show_if: "q_nps >= 9" },
      { id: "q_consent", type: "consent", title: "c", label: "ok" },
      { id: "q_consented", type: "text", title: "t", show_if: "q_consent == true" },
      { id: "q_date", type: "datetime", title: "d", mode: "date" },
      { id: "q_late", type: "text", title: "t", show_if: "q_date > '2026-01-01'" },
      {
        id: "q_matrix",
        type: "matrix",
        title: "mx",
        rows: [{ value: "r", label: "R" }],
        columns: [{ value: "c", label: "C" }],
      },
      { id: "q_after_matrix", type: "text", title: "t", show_if: "has(q_matrix)" },
      { id: "q_read_matrix", type: "text", title: "t", show_if: "q_matrix == 'c'" },
    );
    const shown = (a: Record<string, never | unknown>) => simulate(f, a as never).visibleQuestions;
    expect(shown({})).not.toContain("q_in");
    expect(shown({ q_multi: ["a", "b"] })).toContain("q_in");
    expect(shown({ q_multi: ["a"] })).not.toContain("q_in");
    expect(shown({ q_nps: 9 })).toContain("q_promoter");
    expect(shown({ q_nps: 8 })).not.toContain("q_promoter");
    expect(shown({ q_consent: true })).toContain("q_consented");
    expect(shown({ q_consent: false })).not.toContain("q_consented");
    expect(shown({ q_date: "2026-05-01" })).toContain("q_late");
    expect(shown({ q_matrix: { r: "c" } })).toContain("q_after_matrix");
    expect(shown({})).not.toContain("q_after_matrix");
    expect(shown({ q_matrix: { r: "c" } })).not.toContain("q_read_matrix");
  });
});

describe("Form branding", () => {
  const withBranding = (extra: object) => ({
    schemaVersion: 1,
    title: "T",
    sections: [],
    ...extra,
  });

  test("accepts theme, logo, welcome and ending", () => {
    const r = parseForm(
      withBranding({
        theme: {
          brandColor: "#2563eb",
          textColor: "#111",
          roundness: "large",
          background: "#ffffff",
        },
        logo: { image: "img_logo", size: "small", align: "center" },
        welcome: { title: "Hi", body: "Welcome", buttonLabel: "Start" },
        ending: { title: "Thanks", body: "Bye" },
      }),
    );
    expect(r.ok).toBe(true);
  });

  test("rejects non-hex colors, bad roundness and unknown keys", () => {
    const theme = {
      brandColor: "#2563eb",
      textColor: "#111",
      roundness: "large",
      background: "#fff",
    };
    for (const bad of [
      { ...theme, brandColor: "blue" },
      { ...theme, textColor: "#12" },
      { ...theme, background: "#gggggg" },
      { ...theme, roundness: "huge" },
      { ...theme, extra: 1 },
    ]) {
      expect(parseForm(withBranding({ theme: bad })).ok).toBe(false);
    }
    expect(parseForm(withBranding({ welcome: {} })).ok).toBe(false);
    expect(parseForm(withBranding({ ending: { title: "" } })).ok).toBe(false);
    expect(parseForm(withBranding({ logo: {} })).ok).toBe(false);
  });
});
