import { describe, expect, test } from "bun:test";
import {
  applyOperation,
  applyOperations,
  parseForm,
  renameAnswers,
  renameExpectations,
  runTests,
  type Form,
} from "../src/index";

const form: Form = (() => {
  const r = parseForm({
    schemaVersion: 1,
    title: "Budget",
    sections: [
      {
        id: "s_main",
        title: "Main",
        items: [
          {
            id: "q_total",
            type: "number",
            title: "Total",
            validations: [{ rule: "q_total > 0", message: "positive" }],
          },
          {
            id: "q_fuel",
            type: "single_choice",
            title: "Fuel",
            options: [
              { value: "petrol", label: "Petrol" },
              { value: "ev", label: "EV" },
            ],
          },
          {
            id: "q_part",
            type: "number",
            title: "Part",
            validations: [
              { rule: "max(q_part, 0) <= q_total || q_fuel == 'ev'", message: "too big" },
              { rule: "q_part >= 0", message: "negative" },
            ],
          },
        ],
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
})();

const failing = (f: Form, answers: Record<string, number | string>, id: string) =>
  runTests(f, [{ name: "t", answers, expect: { invalid: [id] } }]).results[0]!.passed;

describe("rename_id and Validation rules", () => {
  test("rules give the same result after renaming ids and option values, swaps included", () => {
    const r = applyOperations(form, [
      { type: "rename_id", from: "q_total", to: "q_tmp" },
      { type: "rename_id", from: "q_part", to: "q_total" },
      { type: "rename_id", from: "q_tmp", to: "q_part" },
      { type: "rename_id", questionId: "q_fuel", from: "ev", to: "electric" },
    ]);
    if (!r.ok) throw new Error(r.error.message);
    // q_total is now the part and q_part the total.
    expect(failing(r.form, { q_part: 10, q_total: 20, q_fuel: "petrol" }, "q_total")).toBe(true);
    expect(failing(r.form, { q_part: 10, q_total: 5, q_fuel: "petrol" }, "q_total")).toBe(false);
    expect(
      runTests(r.form, [
        {
          name: "t",
          answers: { q_part: 10, q_total: 20, q_fuel: "electric" },
          expect: { invalid: [] },
        },
      ]).results[0]!.passed,
    ).toBe(true);
  });
});

describe("delete_item and Validation rules", () => {
  test("is refused while another question's rule reads it, naming the reader", () => {
    const r = applyOperation(form, { type: "delete_item", id: "q_total" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain("q_part.validations[0].rule");
    expect(r.error.message).not.toContain("q_total.validations");
  });

  test("with force removes only the rules that read it, with a note", () => {
    const r = applyOperation(form, { type: "delete_item", id: "q_total", force: true });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.notes).toEqual([expect.stringContaining("q_part.validations[0].rule")]);
    const part = r.form.sections[0]!.items.find((i) => i.id === "q_part");
    expect(part && "validations" in part && part.validations).toEqual([
      { rule: "q_part >= 0", message: "negative" },
    ]);
  });

  test("a question's own rules do not block its deletion", () => {
    expect(applyOperation(form, { type: "delete_item", id: "q_part" }).ok).toBe(true);
  });
});

describe("stored answers and expectations follow a rename", () => {
  test("ids move in keys and lists; option values move in single and list answers", () => {
    const byId = { from: "q_a", to: "q_b" };
    expect(renameAnswers({ q_a: ["x"], q_c: "x" }, byId)).toEqual({ q_b: ["x"], q_c: "x" });
    expect(renameExpectations({ visible: ["q_a"], options: { q_a: ["x"] } }, byId)).toEqual({
      visible: ["q_b"],
      options: { q_b: ["x"] },
    });
    const byValue = { from: "x", to: "y", questionId: "q_a" };
    expect(renameAnswers({ q_a: ["x", "z"], q_c: "x" }, byValue)).toEqual({
      q_a: ["y", "z"],
      q_c: "x",
    });
    expect(renameExpectations({ options: { q_a: ["x"], q_c: ["x"] } }, byValue)).toEqual({
      options: { q_a: ["y"], q_c: ["x"] },
    });
  });
});
