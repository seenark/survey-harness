import { describe, expect, test } from "bun:test";
import { parseForm, runTests, TestCase, type Form } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const car = load(carServiceForm);

describe("runTests: results", () => {
  test("passing expectations", () => {
    const { results } = runTests(car, [
      {
        name: "ev sees battery check",
        answers: { q_fuel: "ev" },
        expect: {
          visible: ["q_fuel", "q_service"],
          hidden: ["q_non_ev_tip", "q_complaint"],
          required: ["q_fuel", "q_service", "q_rating"],
          options: { q_service: ["tyre_rotation", "battery_check"] },
        },
      },
    ]);
    expect(results).toEqual([{ name: "ev sees battery check", passed: true, diff: [] }]);
  });

  test("diff lists expected vs actual per expectation key", () => {
    const { results } = runTests(car, [
      {
        name: "wrong on purpose",
        answers: { q_fuel: "ev", q_rating: 5 },
        expect: {
          visible: ["q_fuel", "q_complaint"],
          hidden: ["q_non_ev_tip", "q_comment"],
          required: ["q_fuel"],
          options: { q_service: ["oil_change"], q_complaint: [] },
        },
      },
    ]);
    const r = results[0]!;
    expect(r.passed).toBe(false);
    expect(r.diff.map((d) => d.key)).toEqual(["visible", "hidden", "required", "options"]);
    const byKey = (key: string) => r.diff.filter((d) => d.key === key);
    const visible = byKey("visible")[0]!;
    expect(visible.expected).toEqual(["q_fuel", "q_complaint"]);
    expect(visible.actual).toEqual(["q_fuel", "q_service", "q_rating", "q_comment"]);
    expect(visible.message).toContain("q_complaint");
    expect(byKey("hidden")[0]!.message).toContain("q_comment");
    expect(byKey("required")[0]!.actual).toEqual(["q_fuel", "q_service", "q_rating"]);
    expect(r.diff.filter((d) => d.key === "options").map((d) => d.questionId)).toEqual([
      "q_service",
    ]);
    expect(r.diff.find((d) => d.key === "options")!.actual).toEqual([
      "battery_check",
      "tyre_rotation",
    ]);
  });

  test("an unknown id expected to be hidden is hidden; expected visible fails", () => {
    const { results } = runTests(car, [
      { name: "a", answers: {}, expect: { hidden: ["q_ghost"] } },
      { name: "b", answers: {}, expect: { visible: ["q_ghost"] } },
    ]);
    expect(results.map((r) => r.passed)).toEqual([true, false]);
  });

  test("a test with no expectations passes", () => {
    expect(runTests(car, [{ name: "x", answers: {}, expect: {} }]).results[0]!.passed).toBe(true);
  });
});

describe("runTests: coverage", () => {
  const all = [
    "q_service/oil_change show_if",
    "q_service/battery_check show_if",
    "q_non_ev_tip show_if",
    "q_complaint show_if",
    "q_complaint required_if",
    "q_photos show_if",
    "q_comment show_if",
  ];
  const label = (u: { questionId: string; optionValue?: string; field: string }) =>
    `${u.questionId}${u.optionValue ? `/${u.optionValue}` : ""} ${u.field}`;
  const tc = (name: string, answers: Record<string, unknown>) =>
    ({ name, answers, expect: {} }) as TestCase;

  test("with no tests every Condition is uncovered", () => {
    const { uncoveredConditions } = runTests(car, []);
    expect(uncoveredConditions.map(label)).toEqual(all);
    expect(uncoveredConditions[2]).toEqual({
      questionId: "q_non_ev_tip",
      field: "show_if",
      condition: "!(q_fuel == 'ev')",
      missing: "true",
    });
  });

  test("a Condition needs both a true and a false evaluation", () => {
    const only = runTests(car, [tc("ev", { q_fuel: "ev", q_rating: 5 })]).uncoveredConditions;
    // q_non_ev_tip: false only; oil_change false only; battery_check true only
    expect(only.map(label)).toContain("q_non_ev_tip show_if");
    expect(only.map(label)).toContain("q_service/battery_check show_if");
    const both = runTests(car, [
      tc("ev", { q_fuel: "ev", q_rating: 5 }),
      tc("petrol", { q_fuel: "petrol", q_rating: 1, q_problems: ["damaged_part"] }),
      tc("late", { q_fuel: "petrol", q_rating: 1, q_problems: ["late"] }),
    ]).uncoveredConditions;
    // q_complaint required_if is only reached while q_complaint is visible, where it is always true,
    // so its false outcome is unreachable and not required;
    // q_comment show_if (has(q_rating)) is false when the rating is unset, and no test leaves it unset.
    expect(both.map((u) => [label(u), u.missing])).toEqual([["q_comment show_if", "false"]]);
  });

  test("show_if mirrored by required_if is covered by one low and one high test", () => {
    const form = load({
      schemaVersion: 1,
      title: "t",
      sections: [
        {
          id: "s_a",
          title: "s",
          questions: [
            { id: "q_rating", type: "rating", title: "r", required: true },
            {
              id: "q_why",
              type: "text",
              title: "why",
              show_if: "q_rating <= 2",
              required_if: "q_rating <= 2",
            },
          ],
        },
      ],
    });
    const r = runTests(form, [tc("low", { q_rating: 1 }), tc("high", { q_rating: 4 })]);
    expect(r.uncoveredConditions).toEqual([]);
    const one = runTests(form, [tc("low", { q_rating: 1 })]).uncoveredConditions;
    expect(one.map((u) => [label(u), u.missing])).toEqual([["q_why show_if", "false"]]);
  });

  test("a Condition behind a hidden parent is not counted as evaluated", () => {
    const { uncoveredConditions } = runTests(car, [
      tc("high", { q_rating: 5 }),
      tc("low", { q_rating: 1, q_problems: ["late"] }),
    ]);
    // q_photos is reached only in the low test and is false there: never true
    const photos = uncoveredConditions.find((u) => label(u) === "q_photos show_if");
    expect(photos?.missing).toBe("true");
  });

  test("capped exploration keeps requiring both outcomes", () => {
    // 15 questions with 3 candidates each (unset, plus two literals) exceed the combination cap.
    const qs = Array.from({ length: 15 }, (_, i) => ({
      id: `q_n${i}`,
      type: "number",
      title: "n",
    }));
    const form = load({
      schemaVersion: 1,
      title: "t",
      sections: [
        {
          id: "s_a",
          title: "s",
          questions: [
            ...qs,
            {
              id: "q_x",
              type: "text",
              title: "x",
              show_if: qs.map((q) => `${q.id} > 1`).join(" && "),
              required_if: "q_n0 > 1",
            },
          ],
        },
      ],
    });
    const all5 = Object.fromEntries(qs.map((q) => [q.id, 5]));
    const u = runTests(form, [tc("t", all5)]).uncoveredConditions;
    // q_x is visible here: show_if true, required_if true. Both false outcomes are required under the cap.
    expect(u.map((x) => [label(x), x.missing])).toEqual([
      ["q_x show_if", "false"],
      ["q_x required_if", "false"],
    ]);
  });
});

describe("TestCase schema", () => {
  test("parses JSON test cases and rejects unknown expectation keys", () => {
    expect(
      TestCase.safeParse({ name: "t", answers: { q_a: 1 }, expect: { visible: ["q_a"] } }).success,
    ).toBe(true);
    expect(TestCase.safeParse({ name: "t", answers: {}, expect: { shown: [] } }).success).toBe(
      false,
    );
  });
});
