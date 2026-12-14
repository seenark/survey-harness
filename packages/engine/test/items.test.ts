import { branding } from "./fixtures/branding";
import { describe, expect, test } from "bun:test";
import {
  answerSchema,
  cleanSubmission,
  parseForm,
  runTests,
  simulate,
  validate,
  walkItems,
  type Form,
} from "../src/index";

const text = (id: string, extra: object = {}) => ({ type: "text", id, title: id, ...extra });
const doc = (...items: unknown[]) => ({
  schemaVersion: 1,
  ...branding,
  title: "T",
  sections: [{ id: "s_a", title: "A", items }],
});
const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const group = (id: string, items: unknown[], extra: object = {}) => ({
  type: "group",
  id,
  title: id,
  items,
  ...extra,
});

describe("parseForm items", () => {
  test("accepts every item kind and the document-level fields", () => {
    const r = parseForm({
      ...doc(
        group("g_a", [text("q_in")], { body: "Intro", align: "center" }),
        { type: "text_block", id: "t_a", body: "Hello", style: "note" },
        { type: "image", id: "i_a", image: "img_one", alt: "One", size: "full" },
        {
          type: "row",
          id: "r_a",
          columns: [[text("q_l")], [{ type: "image", id: "i_b", image: "img_one", alt: "x" }]],
        },
      ),
      language: "en",
      layout: "paged",
      logo: { image: "img_one" },
      cover: { image: "img_one", alt: "Cover", height: "tall" },
      images: [{ id: "img_one", fileId: "file_000001", width: 10, height: 10 }],
    });
    expect(r.ok).toBe(true);
  });

  test("walkItems visits parents before children and row cells in column order", () => {
    const form = load(
      doc(group("g_a", [text("q_in")]), {
        type: "row",
        id: "r_a",
        columns: [[text("q_l")], [text("q_r")]],
      }),
    );
    const seen: string[] = [];
    walkItems(form, (item, { depth, parent }) =>
      seen.push(`${item.id}:${depth}:${parent?.id ?? "-"}`),
    );
    expect(seen).toEqual(["g_a:0:-", "q_in:1:g_a", "r_a:0:-", "q_l:1:r_a", "q_r:1:r_a"]);
  });

  test("groups nest at most 5 deep", () => {
    const nest = (depth: number): unknown =>
      group(`g_${depth}`, depth > 1 ? [nest(depth - 1)] : []);
    expect(parseForm(doc(nest(5))).ok).toBe(true);
    const r = parseForm(doc(nest(6)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]!.message).toContain("at most 5");
  });

  test("a row cell is never a group or a row", () => {
    for (const cell of [group("g_x", []), { type: "row", id: "r_x", columns: [] }]) {
      const r = parseForm(doc({ type: "row", id: "r_a", columns: [[cell], []] }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors[0]!.message).toContain("text_block");
    }
  });

  test("ids are unique across sections and every kind of item", () => {
    expect(parseForm(doc(group("g_a", [text("q_a")]), text("q_a"))).ok).toBe(false);
    expect(parseForm(doc({ type: "text_block", id: "s_a", body: "x" })).ok).toBe(false);
    const r = parseForm({
      ...doc(text("q_a")),
      sections: [
        { id: "s_a", title: "A", items: [] },
        { id: "s_a", title: "B", items: [] },
      ],
    });
    expect(r.ok).toBe(false);
  });

  test("id prefixes are enforced per kind", () => {
    expect(parseForm(doc({ type: "text_block", id: "q_a", body: "x" })).ok).toBe(false);
    expect(parseForm(doc(group("t_a", []))).ok).toBe(false);
  });
});

describe("simulate visibility", () => {
  const form = load({
    schemaVersion: 1,
    ...branding,
    title: "T",
    sections: [
      {
        id: "s_a",
        title: "A",
        items: [text("q_gate"), { type: "text_block", id: "t_a", body: "hi" }],
      },
      {
        id: "s_b",
        title: "B",
        show_if: "q_gate == 'yes'",
        items: [
          group("g_a", [text("q_in_group")], { show_if: "q_gate == 'yes'" }),
          {
            type: "row",
            id: "r_a",
            show_if: "q_gate == 'yes'",
            columns: [[text("q_in_row")], [{ type: "text_block", id: "t_b", body: "x" }]],
          },
          text("q_plain"),
        ],
      },
    ],
  });

  test("hidden section, group and row hide everything inside", () => {
    const hidden = simulate(form, { q_gate: "no", q_in_group: "x", q_in_row: "y", q_plain: "z" });
    expect(hidden.visibleSections).toEqual(["s_a"]);
    expect(hidden.visibleItems).toEqual(["q_gate", "t_a"]);
    expect(hidden.visibleQuestions).toEqual(["q_gate"]);
    expect(hidden.failedRules).toEqual({});
  });

  test("visible items come in document order, row cells by column", () => {
    const shown = simulate(form, { q_gate: "yes" });
    expect(shown.visibleSections).toEqual(["s_a", "s_b"]);
    expect(shown.visibleItems).toEqual([
      "q_gate",
      "t_a",
      "g_a",
      "q_in_group",
      "r_a",
      "q_in_row",
      "t_b",
      "q_plain",
    ]);
  });

  test("a hidden group hides only its own contents", () => {
    const f = load(
      doc(text("q_a"), group("g_a", [text("q_b")], { show_if: "q_a == 'x'" }), text("q_c")),
    );
    expect(simulate(f, {}).visibleQuestions).toEqual(["q_a", "q_c"]);
    expect(simulate(f, { q_a: "x" }).visibleQuestions).toEqual(["q_a", "q_b", "q_c"]);
  });

  test("cleanSubmission drops answers under hidden sections, groups and rows", () => {
    const r = cleanSubmission(form, { q_gate: "no", q_in_group: "x", q_in_row: "y", q_plain: "z" });
    expect(r).toEqual({ ok: true, answers: { q_gate: "no" } });
    const shown = cleanSubmission(form, { q_gate: "yes", q_in_group: "x" });
    expect(shown).toEqual({ ok: true, answers: { q_gate: "yes", q_in_group: "x" } });
  });

  test("required questions inside a hidden group are not required", () => {
    const f = load(
      doc(text("q_a"), group("g_a", [text("q_b", { required: true })], { show_if: "q_a == 'x'" })),
    );
    expect(cleanSubmission(f, {}).ok).toBe(true);
    expect(cleanSubmission(f, { q_a: "x" })).toEqual({ ok: false, missing: ["q_b"], invalid: [] });
  });
});

describe("Conditions on sections and items", () => {
  const codes = (f: Form) => validate(f).map((i) => i.code);

  test("forward, unknown and broken references are reported", () => {
    const f = load(
      doc(group("g_a", [text("q_a")], { show_if: "q_later == 'x'" }), text("q_later")),
    );
    expect(codes(f)).toContain("condition_forward_reference");
    const unknown = load(doc({ type: "text_block", id: "t_a", body: "x", show_if: "q_nope == 1" }));
    expect(
      validate(unknown).find((i) => i.code === "condition_unknown_question")?.location.itemId,
    ).toBe("t_a");
    const syntax = load({
      schemaVersion: 1,
      ...branding,
      title: "T",
      sections: [{ id: "s_a", title: "A", show_if: "q_x ==", items: [] }],
    });
    expect(validate(syntax)[0]).toMatchObject({
      code: "condition_syntax",
      location: { sectionId: "s_a" },
    });
  });

  test("a group that cannot ever show hides its questions in exploration", () => {
    const f = load(doc(text("q_a"), group("g_a", [text("q_b")], { show_if: "q_a == 'x'" })));
    expect(codes(f)).toEqual([]);
    expect(runTests(f, []).uncoveredConditions.map((c) => c.questionId)).toContain("g_a");
  });

  test("questions inside a gated section never show when its Condition is impossible", () => {
    const f = load({
      schemaVersion: 1,
      ...branding,
      title: "T",
      sections: [
        { id: "s_a", title: "A", items: [text("q_a")] },
        { id: "s_b", title: "B", show_if: "q_a == 'x' && q_a == 'y'", items: [text("q_b")] },
      ],
    });
    expect(codes(f)).toContain("question_never_visible");
  });
});

describe("new question fields", () => {
  const answer = (def: object, value: unknown) =>
    answerSchema(
      load(doc({ id: "q_a", title: "t", ...def })).sections[0]!.items[0] as never,
    ).safeParse(value).success;

  test("decimals: 0 is whole numbers, n limits decimal places", () => {
    expect(answer({ type: "number", decimals: 0 }, 3)).toBe(true);
    expect(answer({ type: "number", decimals: 0 }, 3.5)).toBe(false);
    expect(answer({ type: "number", decimals: 2 }, 3.14)).toBe(true);
    expect(answer({ type: "number", decimals: 2 }, 0.125)).toBe(false);
    expect(answer({ type: "number", decimals: 1 }, 0.1 + 0.2)).toBe(true);
    expect(answer({ type: "number" }, 3.14159)).toBe(true);
    expect(parseForm(doc({ type: "number", id: "q_a", title: "t", integer: true })).ok).toBe(false);
  });

  test("url answers must be absolute http(s) URLs", () => {
    expect(answer({ type: "url" }, "https://example.com/a?b=1")).toBe(true);
    for (const bad of [
      "example.com",
      "ftp://example.com",
      "javascript:alert(1)",
      "https://a b.com",
      5,
    ]) {
      expect(answer({ type: "url" }, bad)).toBe(false);
    }
  });

  test("minDate and maxDate refuse answers outside", () => {
    const def = { type: "datetime", mode: "date", minDate: "2026-01-10", maxDate: "2026-01-20" };
    expect(answer(def, "2026-01-10")).toBe(true);
    expect(answer(def, "2026-01-20")).toBe(true);
    expect(answer(def, "2026-01-09")).toBe(false);
    expect(answer(def, "2026-01-21")).toBe(false);
    expect(answer({ ...def, mode: "datetime" }, "2026-01-21T10:00")).toBe(false);
    expect(parseForm(doc({ id: "q_a", title: "t", ...def, minDate: "2026-02-01" })).ok).toBe(false);
  });

  test("validations, prefill_from_url, placeholder and option images parse", () => {
    const r = parseForm(
      doc({
        type: "single_choice",
        id: "q_a",
        title: "t",
        prefill_from_url: true,
        validations: [{ rule: "true", message: "m" }],
        options: [{ value: "a", label: "A", image: "img_a" }],
      }),
    );
    expect(r.ok).toBe(true);
    expect(parseForm(doc({ type: "text", id: "q_a", title: "t", placeholder: "p" })).ok).toBe(true);
    expect(
      parseForm(
        doc({
          type: "single_choice",
          id: "q_a",
          title: "t",
          options: [{ value: "a", label: "A", image: "bad" }],
        }),
      ).ok,
    ).toBe(false);
  });
});
