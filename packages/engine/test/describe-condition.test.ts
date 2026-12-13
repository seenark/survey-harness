import { describe, expect, test } from "bun:test";
import { describeCondition, parseForm, type Form } from "../src/index";

const parsed = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_a",
      title: "A",
      questions: [
        {
          id: "q_fuel",
          type: "single_choice",
          title: "Fuel",
          options: [
            { value: "ev", label: "Electric" },
            { value: "petrol", label: "Petrol" },
          ],
        },
        { id: "q_rating", type: "number", title: "Rating" },
        {
          id: "q_issues",
          type: "multi_choice",
          title: "Issues",
          options: [{ value: "late", label: "Late" }],
        },
        { id: "q_note", type: "text", title: "Note" },
      ],
    },
  ],
});
if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
const form: Form = parsed.form;
const node = (src: string) => {
  const r = describeCondition(form, src);
  if (!r.ok) throw new Error(`not described: ${src}`);
  return r.node;
};

describe("describeCondition", () => {
  test("comparison resolves title and option label", () => {
    expect(node("q_fuel == 'ev'")).toEqual({
      kind: "compare",
      questionId: "q_fuel",
      questionTitle: "Fuel",
      op: "==",
      value: "ev",
      valueLabel: "Electric",
    });
  });

  test("numbers are plain numbers, not BigInt, and a literal on the left flips the operator", () => {
    expect(node("q_rating <= 2")).toMatchObject({ op: "<=", value: 2 });
    expect(node("3 < q_rating")).toMatchObject({ op: ">", value: 3 });
  });

  test("a value without an option has no label", () => {
    expect(node("q_note == 'hi'")).not.toHaveProperty("valueLabel");
  });

  test("&& and || flatten chains; ! wraps", () => {
    const n = node("q_rating < 3 && q_fuel == 'ev' && has(q_note)");
    expect(n.kind).toBe("and");
    if (n.kind === "and")
      expect(n.children.map((c) => c.kind)).toEqual(["compare", "compare", "answered"]);
    expect(node("q_rating < 3 || q_rating > 4").kind).toBe("or");
    expect(node("!(q_fuel == 'ev')")).toMatchObject({
      kind: "not",
      child: { kind: "compare" },
    });
  });

  test("in a list keeps labels", () => {
    expect(node("q_fuel in ['ev', 'gas']")).toMatchObject({
      kind: "in",
      questionId: "q_fuel",
      values: [{ value: "ev", label: "Electric" }, { value: "gas" }],
    });
  });

  test("value in a multi-choice question is contains", () => {
    expect(node("'late' in q_issues")).toMatchObject({
      kind: "contains",
      questionId: "q_issues",
      value: "late",
      valueLabel: "Late",
    });
  });

  test("has() is answered", () => {
    expect(node("has(q_note)")).toEqual({
      kind: "answered",
      questionId: "q_note",
      questionTitle: "Note",
    });
  });

  test("anything else falls back to the source", () => {
    for (const src of [
      "q_note.size() > 2",
      "q_unknown == 1",
      "q_rating ==",
      "q_rating == q_rating",
      "q_rating + 1 > 2",
    ]) {
      expect(describeCondition(form, src)).toEqual({ ok: false, source: src });
    }
  });
});
