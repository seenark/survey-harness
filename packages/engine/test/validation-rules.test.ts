import { describe, expect, test } from "bun:test";
import { cleanSubmission, parseForm, runTests, simulate, validate, type Form } from "../src/index";

const load = (questions: unknown[]): Form => {
  const r = parseForm({
    schemaVersion: 1,
    title: "T",
    sections: [{ id: "s_main", title: "Main", items: questions }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const rule = (rule: string, message = "bad") => ({ validations: [{ rule, message }] });
const codes = (form: Form) =>
  validate(form)
    .filter((i) => i.code.startsWith("validation_") || i.code === "condition_unknown_question")
    .map((i) => i.code);

describe("Validation rules at runtime", () => {
  const staff = load([
    { id: "q_total", type: "number", title: "Total" },
    {
      id: "q_it",
      type: "number",
      title: "IT",
      ...rule("q_it <= q_total", "IT exceeds total"),
    },
  ]);

  test("dynamic maximum from another answer", () => {
    expect(simulate(staff, { q_total: 5, q_it: 6 }).failedRules).toEqual({
      q_it: [{ index: 0, message: "IT exceeds total" }],
    });
    expect(simulate(staff, { q_total: 5, q_it: 5 }).failedRules).toEqual({});
  });

  test("a rule reading an unset question passes", () => {
    expect(simulate(staff, { q_it: 99 }).failedRules).toEqual({});
  });

  test("an unanswered question runs no rule", () => {
    expect(simulate(staff, { q_total: 5 }).failedRules).toEqual({});
  });

  test("sum equals total, with integer literals and decimals", () => {
    const form = load([
      { id: "q_a", type: "number", title: "A" },
      { id: "q_b", type: "number", title: "B" },
      { id: "q_total", type: "number", title: "Total", ...rule("q_a + q_b == q_total", "sum") },
      {
        id: "q_half",
        type: "number",
        title: "Half",
        ...rule("q_half * 2 <= max(q_total, 10)", "half"),
      },
    ]);
    expect(simulate(form, { q_a: 2, q_b: 3, q_total: 5 }).failedRules).toEqual({});
    expect(Object.keys(simulate(form, { q_a: 2, q_b: 3, q_total: 6 }).failedRules)).toEqual([
      "q_total",
    ]);
    expect(Object.keys(simulate(form, { q_total: 6, q_half: 6 }).failedRules)).toEqual(["q_half"]);
    expect(simulate(form, { q_total: 6, q_half: 5 }).failedRules).toEqual({});
  });

  test("Thai postcode with matches() and size()", () => {
    const form = load([
      {
        id: "q_zip",
        type: "text",
        title: "Zip",
        validations: [
          { rule: "q_zip.matches('^[0-9]{5}$')", message: "five digits" },
          { rule: "size(q_zip) == 5", message: "length" },
          { rule: "matches(q_zip, '^[0-9]+$')", message: "digits" },
        ],
      },
    ]);
    expect(simulate(form, { q_zip: "10110" }).failedRules).toEqual({});
    expect(simulate(form, { q_zip: "1011a" }).failedRules.q_zip).toEqual([
      { index: 0, message: "five digits" },
      { index: 2, message: "digits" },
    ]);
  });

  test("a hidden question runs no rule", () => {
    const form = load([
      { id: "q_on", type: "consent", title: "On", label: "ok" },
      { id: "q_x", type: "number", title: "X", show_if: "q_on == true", ...rule("q_x < 1") },
    ]);
    expect(simulate(form, { q_on: false, q_x: 5 }).failedRules).toEqual({});
    expect(Object.keys(simulate(form, { q_on: true, q_x: 5 }).failedRules)).toEqual(["q_x"]);
  });

  test("runTests checks expect.invalid", () => {
    const r = runTests(staff, [
      { name: "ok", answers: { q_total: 5, q_it: 6 }, expect: { invalid: ["q_it"] } },
      { name: "fine", answers: { q_total: 5, q_it: 5 }, expect: { invalid: [] } },
      { name: "wrong", answers: { q_total: 5, q_it: 5 }, expect: { invalid: ["q_it"] } },
    ]);
    expect(r.results.map((x) => x.passed)).toEqual([true, true, false]);
    expect(r.results[2]!.diff[0]).toMatchObject({ key: "invalid", actual: [] });
  });

  test("cleanSubmission reports failing rules with their messages", () => {
    expect(cleanSubmission(staff, { q_total: 5, q_it: 6 })).toEqual({
      ok: false,
      missing: [],
      invalid: [{ questionId: "q_it", message: "IT exceeds total" }],
    });
    expect(cleanSubmission(staff, { q_total: 5, q_it: 2 }).ok).toBe(true);
  });

  test("number decimals and date bounds give clear messages", () => {
    const form = load([
      { id: "q_n", type: "number", title: "N", decimals: 1 },
      {
        id: "q_d",
        type: "datetime",
        title: "D",
        mode: "date",
        minDate: "2025-01-01",
        maxDate: "2025-12-31",
      },
    ]);
    const r = cleanSubmission(form, { q_n: 1.25, q_d: "2024-06-01" });
    expect(r.ok === false && r.invalid.map((i) => i.message)).toEqual([
      "Answer may have at most 1 decimal place(s)",
      "Date must be on or after 2025-01-01",
    ]);
  });
});

describe("respondent error codes", () => {
  test("answer errors carry a stable code and params; rule messages carry none", () => {
    const form = load([
      { id: "q_n", type: "number", title: "N", min: 3 },
      { id: "q_u", type: "url", title: "U" },
      { id: "q_t", type: "text", title: "T", validations: [{ rule: "false", message: "ไม่ผ่าน" }] },
    ]);
    const r = cleanSubmission(form, { q_n: 1, q_u: "x", q_t: "a" });
    expect(r.ok === false && r.invalid.map(({ message: _m, ...e }) => e)).toEqual([
      { questionId: "q_n", code: "number_min", params: { min: 3 } },
      { questionId: "q_u", code: "url" },
      { questionId: "q_t" },
    ]);
  });
});

describe("Validation rules static checks", () => {
  const withRule = (r: string) =>
    load([
      { id: "q_a", type: "number", title: "A" },
      { id: "q_s", type: "text", title: "S", ...rule(r) },
      { id: "q_later", type: "number", title: "L" },
    ]);

  test("valid rules report nothing", () => {
    for (const r of [
      "q_s.matches('^[0-9]+$')",
      "size(q_s) <= 10 && q_a + 1 > max(q_a, 2)",
      "has(q_a) || q_s != ''",
    ]) {
      expect(codes(withRule(r))).toEqual([]);
    }
  });

  test("validation_syntax", () => {
    expect(codes(withRule("q_a <="))).toEqual(["validation_syntax"]);
    expect(codes(withRule("q_s.matches('[(')"))).toEqual(["validation_syntax"]);
    expect(codes(withRule("q_a > 1 ? true : false"))).toEqual(["validation_syntax"]);
  });

  test("validation_type_mismatch", () => {
    expect(codes(withRule("q_s + 1 > 2"))).toEqual(["validation_type_mismatch"]);
    expect(codes(withRule("q_a == 'x'"))).toEqual(["validation_type_mismatch"]);
    expect(codes(withRule("q_a + 1"))).toEqual(["validation_type_mismatch"]);
    expect(codes(withRule("size(q_a) > 1"))).toEqual(["validation_type_mismatch"]);
    expect(codes(withRule("q_a.matches('x')"))).toEqual(["validation_type_mismatch"]);
  });

  test("validation_forward_reference allows the question itself and earlier ones only", () => {
    const issues = validate(withRule("size(q_s) > 0 && q_a > 0 && q_later > 0"));
    expect(issues.map((i) => i.code)).toContain("validation_forward_reference");
    expect(issues.find((i) => i.code === "validation_forward_reference")).toMatchObject({
      location: { questionId: "q_s", field: "validations[0].rule" },
      params: { name: "q_later", questionId: "q_s" },
    });
  });

  test("unknown question ids reuse condition_unknown_question", () => {
    expect(codes(withRule("q_zzz > 1"))).toEqual(["condition_unknown_question"]);
  });
});
