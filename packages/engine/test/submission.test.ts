import { describe, expect, test } from "bun:test";
import { cleanSubmission, parseForm, type Form } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const car = load(carServiceForm);
const errorsOf = (form: Form, answers: Record<string, unknown>) => {
  const r = cleanSubmission(form, answers);
  if (r.ok) throw new Error(`expected errors, got ${JSON.stringify(r.answers)}`);
  return {
    ...Object.fromEntries(r.missing.map((id) => [id, "This question is required"])),
    ...Object.fromEntries(r.invalid.map((e) => [e.questionId, e.message])),
  };
};

describe("cleanSubmission", () => {
  test("keeps visible valid answers and drops unknown and hidden ones", () => {
    const r = cleanSubmission(car, {
      q_fuel: "petrol",
      q_service: "oil_change",
      q_rating: 5,
      q_complaint: "should be hidden",
      q_problems: ["damaged_part"],
      q_photos: ["file_aaaaaa"],
      q_ghost: "nope",
    });
    expect(r).toEqual({
      ok: true,
      answers: { q_fuel: "petrol", q_service: "oil_change", q_rating: 5 },
    });
  });

  test("a later answer depending on a dropped one does not leak through", () => {
    const r = cleanSubmission(car, {
      q_fuel: "ev",
      q_service: "battery_check",
      q_rating: 1,
      q_complaint: "slow",
      q_problems: ["late"],
      q_photos: ["file_aaaaaa"],
    });
    expect(r.ok && r.answers).toEqual({
      q_fuel: "ev",
      q_service: "battery_check",
      q_rating: 1,
      q_complaint: "slow",
      q_problems: ["late"],
    });
  });

  test("conditional visibility follows multi choice answers", () => {
    const r = cleanSubmission(car, {
      q_fuel: "ev",
      q_service: "tyre_rotation",
      q_rating: 2,
      q_complaint: "damaged",
      q_problems: ["damaged_part"],
      q_photos: ["file_aaaaaa", "file_bbbbbb"],
    });
    expect(r.ok && r.answers.q_photos).toEqual(["file_aaaaaa", "file_bbbbbb"]);
  });

  test("rejects missing required questions, including required_if", () => {
    expect(Object.keys(errorsOf(car, {}))).toEqual(["q_fuel", "q_service", "q_rating"]);
    const e = errorsOf(car, { q_fuel: "ev", q_service: "tyre_rotation", q_rating: 1 });
    expect(Object.keys(e)).toEqual(["q_complaint"]);
    expect(e.q_complaint).toContain("required");
  });

  test("empty strings and lists count as unanswered; optional ones are dropped", () => {
    const r = cleanSubmission(car, {
      q_fuel: "ev",
      q_service: "tyre_rotation",
      q_rating: 3,
      q_comment: "",
    });
    expect(r.ok && "q_comment" in r.answers).toBe(false);
    expect(
      Object.keys(errorsOf(car, { q_fuel: "", q_service: "tyre_rotation", q_rating: 3 })),
    ).toEqual(["q_fuel"]);
  });

  test("treats a choice from a hidden option as unanswered", () => {
    expect(cleanSubmission(car, { q_fuel: "ev", q_service: "oil_change", q_rating: 5 })).toEqual({
      ok: false,
      missing: ["q_service"],
      invalid: [],
    });
  });

  test("rejects values that are not options at all, and wrong types", () => {
    expect(
      errorsOf(car, { q_fuel: "diesel", q_service: "tyre_rotation", q_rating: 5 }).q_fuel,
    ).toBeDefined();
    expect(
      errorsOf(car, { q_fuel: "ev", q_service: "tyre_rotation", q_rating: 9 }).q_rating,
    ).toContain("1 to 5");
    expect(
      errorsOf(car, { q_fuel: "ev", q_service: "tyre_rotation", q_rating: "5" }).q_rating,
    ).toBeDefined();
  });

  test("file answers are checked for count only", () => {
    const base = {
      q_fuel: "ev",
      q_service: "tyre_rotation",
      q_rating: 1,
      q_complaint: "x",
      q_problems: ["damaged_part"],
    };
    const e = errorsOf(car, {
      ...base,
      q_photos: ["file_aaaaaa", "file_bbbbbb", "file_cccccc", "file_dddddd"],
    });
    expect(e.q_photos).toContain("at most 3");
    expect(cleanSubmission(car, { ...base, q_photos: ["file_aaaaaa"] }).ok).toBe(true);
  });

  test("drops a choice from an option hidden inside a multi choice", () => {
    const f = load({
      schemaVersion: 1,
      title: "T",
      sections: [
        {
          id: "s_a",
          title: "A",
          items: [
            { id: "q_gate", type: "consent", title: "g", label: "ok" },
            {
              id: "q_m",
              type: "multi_choice",
              title: "m",
              options: [
                { value: "a", label: "A" },
                { value: "secret", label: "S", show_if: "q_gate == true" },
              ],
            },
          ],
        },
      ],
    });
    expect(cleanSubmission(f, { q_m: ["a", "secret"] })).toEqual({
      ok: true,
      answers: { q_m: ["a"] },
    });
    expect(cleanSubmission(f, { q_gate: true, q_m: ["a", "secret"] })).toEqual({
      ok: true,
      answers: { q_gate: true, q_m: ["a", "secret"] },
    });
  });

  test("required consent must be true; required matrix needs every row", () => {
    const f = load({
      schemaVersion: 1,
      title: "T",
      sections: [
        {
          id: "s_a",
          title: "A",
          items: [
            { id: "q_c", type: "consent", title: "c", label: "ok", required: true },
            {
              id: "q_mx",
              type: "matrix",
              title: "mx",
              required: true,
              rows: [
                { value: "r1", label: "R1" },
                { value: "r2", label: "R2" },
              ],
              columns: [{ value: "c1", label: "C1" }],
            },
          ],
        },
      ],
    });
    expect(errorsOf(f, { q_c: false, q_mx: { r1: "c1" } })).toEqual({
      q_c: expect.stringContaining("consent"),
      q_mx: expect.stringContaining("r2"),
    });
    expect(errorsOf(f, {}).q_c).toBeDefined();
    expect(cleanSubmission(f, { q_c: true, q_mx: { r1: "c1", r2: "c1" } }).ok).toBe(true);
  });

  test("an optional consent left false is stored as false", () => {
    const f = load({
      schemaVersion: 1,
      title: "T",
      sections: [
        {
          id: "s_a",
          title: "A",
          items: [{ id: "q_c", type: "consent", title: "c", label: "ok" }],
        },
      ],
    });
    expect(cleanSubmission(f, { q_c: false })).toEqual({ ok: true, answers: { q_c: false } });
  });

  test("does not mutate its inputs", () => {
    const answers = { q_fuel: "ev", q_service: "tyre_rotation", q_rating: 5, q_ghost: 1 };
    const before = structuredClone(answers);
    cleanSubmission(car, answers);
    expect(answers).toEqual(before);
  });
});
