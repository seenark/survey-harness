import { describe, expect, test } from "bun:test";
import {
  cleanSubmission,
  compileCondition,
  evaluateCondition,
  parseForm,
  simulate,
  type Form,
} from "../src/index";

const load = (items: unknown[]): Form => {
  const r = parseForm({
    schemaVersion: 1,
    title: "T",
    sections: [{ id: "s_a", title: "A", items }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};

const gate = { id: "q_gate", type: "consent", title: "g", label: "ok" };
const options = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
  { value: "secret", label: "S", show_if: "q_gate == true" },
];

describe("a selected option that is hidden", () => {
  const form = load([
    gate,
    { id: "q_m", type: "multi_choice", title: "m", required: true, maxSelections: 2, options },
    {
      id: "q_after",
      type: "text",
      title: "after",
      show_if: "'secret' in q_m",
    },
    {
      id: "q_n",
      type: "text",
      title: "n",
      validations: [{ rule: "size(q_m) == 1", message: "one" }],
    },
  ]);

  test("is not counted, stored, or seen by Conditions and Validation rules", () => {
    const answers = { q_m: ["a", "secret"], q_after: "x", q_n: "y" };
    expect(simulate(form, answers).visibleQuestions).not.toContain("q_after");
    expect(simulate(form, answers).failedRules).toEqual({});
    expect(cleanSubmission(form, answers)).toEqual({
      ok: true,
      answers: { q_m: ["a"], q_n: "y" },
    });
    expect(cleanSubmission(form, { q_m: ["a", "b", "secret"] }).ok).toBe(true);
  });

  test("counts again once the option is shown", () => {
    const answers = { q_gate: true, q_m: ["a", "secret"] };
    expect(simulate(form, answers).visibleQuestions).toContain("q_after");
  });

  test("alone leaves a required question unanswered", () => {
    expect(cleanSubmission(form, { q_m: ["secret"] })).toEqual({
      ok: false,
      missing: ["q_m"],
      invalid: [],
    });
  });
});

describe("own keys only", () => {
  test("a required matrix needs every row, whatever the rows are called", () => {
    const form = load([
      {
        id: "q_mx",
        type: "matrix",
        title: "mx",
        required: true,
        rows: [
          { value: "r1", label: "R1" },
          { value: "constructor", label: "C" },
        ],
        columns: [{ value: "c1", label: "C1" }],
      },
    ]);
    const r = cleanSubmission(form, { q_mx: { r1: "c1" } });
    expect(!r.ok && r.invalid[0]?.code).toBe("matrix_incomplete");
    expect(cleanSubmission(form, { q_mx: { r1: "c1", constructor: "c1" } }).ok).toBe(true);
  });

  test("Conditions do not read inherited properties", () => {
    expect(evaluateCondition("has(constructor)", {})).toBe(false);
    expect(evaluateCondition("has(toString) || has(valueOf)", {})).toBe(false);
  });

  test("a __proto__ matrix key neither throws nor pollutes", () => {
    const form = load([
      {
        id: "q_mx",
        type: "matrix",
        title: "mx",
        rows: [{ value: "r1", label: "R1" }],
        columns: [{ value: "c1", label: "C1" }],
      },
    ]);
    const answers = JSON.parse('{"q_mx":{"r1":"c1","__proto__":"c1"}}') as Record<string, unknown>;
    expect(cleanSubmission(form, answers)).toEqual({
      ok: true,
      answers: { q_mx: { r1: "c1" } },
    });
    expect(Object.prototype).not.toHaveProperty("r1");
  });
});

describe("compiled Condition cache", () => {
  test("drops the oldest entry once full", () => {
    const compiled = () => {
      const r = compileCondition("q_oldest == 1");
      if (!r.ok) throw new Error(r.error.message);
      return r.condition;
    };
    const first = compiled();
    expect(compiled()).toBe(first);
    for (let i = 0; i < 5_000; i++) compileCondition(`q_fill == ${i}`);
    expect(compiled()).not.toBe(first);
  });
});
