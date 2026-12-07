import { describe, expect, test } from "bun:test";
import { parseForm, simulate, type Form } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const car = load(carServiceForm);

describe("simulate: car service fixture", () => {
  test("with no answers only unconditional questions show, in document order", () => {
    const r = simulate(car, {});
    expect(r.visibleQuestions).toEqual(["q_fuel", "q_service", "q_rating"]);
    expect(r.requiredQuestions).toEqual(["q_fuel", "q_service", "q_rating"]);
  });

  test("negated condition is false while its question is unset", () => {
    expect(simulate(car, {}).visibleQuestions).not.toContain("q_non_ev_tip");
    expect(simulate(car, { q_fuel: "petrol" }).visibleQuestions).toContain("q_non_ev_tip");
    expect(simulate(car, { q_fuel: "ev" }).visibleQuestions).not.toContain("q_non_ev_tip");
  });

  test("options are filtered by an earlier answer", () => {
    expect(simulate(car, {}).visibleOptions.q_service).toEqual(["tyre_rotation"]);
    expect(simulate(car, { q_fuel: "ev" }).visibleOptions.q_service).toEqual([
      "battery_check",
      "tyre_rotation",
    ]);
    expect(simulate(car, { q_fuel: "petrol" }).visibleOptions.q_service).toEqual([
      "oil_change",
      "tyre_rotation",
    ]);
    expect(simulate(car, { q_fuel: "ev" }).visibleOptions.q_fuel).toEqual(["ev", "petrol"]);
  });

  test("hidden questions have no visibleOptions entry", () => {
    expect(simulate(car, {}).visibleOptions.q_problems).toBeUndefined();
  });

  test("a low rating opens the nested chain; rating of exactly 2 counts as low", () => {
    const low = simulate(car, { q_rating: 2 });
    expect(low.visibleQuestions).toEqual([
      "q_fuel",
      "q_service",
      "q_rating",
      "q_complaint",
      "q_problems",
      "q_comment",
    ]);
    expect(low.requiredQuestions).toContain("q_complaint");
    expect(low.visibleOptions.q_problems).toEqual(["damaged_part", "late", "rude_staff"]);
    const edge = simulate(car, { q_rating: 3 });
    expect(edge.visibleQuestions).not.toContain("q_complaint");
    expect(simulate(car, { q_rating: 2.5 }).visibleQuestions).not.toContain("q_complaint");
  });

  test("a grandchild shows only when a multi choice answer contains its value ('in')", () => {
    const r = simulate(car, { q_rating: 1, q_problems: ["late", "damaged_part"] });
    expect(r.visibleQuestions).toContain("q_photos");
    expect(simulate(car, { q_rating: 1, q_problems: ["late"] }).visibleQuestions).not.toContain(
      "q_photos",
    );
  });

  test("hiding cascades: answers to hidden questions are ignored and children vanish", () => {
    const r = simulate(car, { q_rating: 5, q_complaint: "x", q_problems: ["damaged_part"] });
    expect(r.visibleQuestions).toEqual(["q_fuel", "q_service", "q_rating", "q_comment"]);
    expect(r.visibleQuestions).not.toContain("q_photos");
  });

  test("required_if only applies while visible and true", () => {
    expect(simulate(car, { q_rating: 5 }).requiredQuestions).not.toContain("q_complaint");
  });

  test("has() reflects whether the question was answered", () => {
    expect(simulate(car, {}).visibleQuestions).not.toContain("q_comment");
    expect(simulate(car, { q_rating: 4 }).visibleQuestions).toContain("q_comment");
  });
});

describe("simulate: semantics", () => {
  const form = (questions: unknown[]) =>
    load({ schemaVersion: 1, title: "T", sections: [{ id: "s_a", title: "A", questions }] });
  const t = (id: string, extra: object = {}) => ({ id, type: "text", title: id, ...extra });

  test("a hidden question's answer is unset for later conditions", () => {
    const f = form([
      t("q_a", { show_if: "false" }),
      t("q_b", { show_if: "has(q_a)" }),
      t("q_c", { show_if: "!has(q_a)" }),
    ]);
    const r = simulate(f, { q_a: "x" });
    expect(r.visibleQuestions).toEqual(["q_c"]);
  });

  test("a condition on a later question sees it as unset", () => {
    const f = form([t("q_a", { show_if: "has(q_b)" }), t("q_b")]);
    expect(simulate(f, { q_b: "x" }).visibleQuestions).toEqual(["q_b"]);
  });

  test("unset absorbed by || lets the condition decide", () => {
    const f = form([t("q_a"), t("q_b", { show_if: "q_a == 'x' || true" })]);
    expect(simulate(f, {}).visibleQuestions).toEqual(["q_a", "q_b"]);
  });

  test("required: true, and required_if true, only when visible", () => {
    const f = form([
      t("q_a", { required: true }),
      t("q_b", { required_if: "q_a == 'x'" }),
      t("q_c", { required: true, show_if: "q_a == 'z'" }),
    ]);
    expect(simulate(f, { q_a: "x" }).requiredQuestions).toEqual(["q_a", "q_b"]);
    expect(simulate(f, { q_a: "z" }).requiredQuestions).toEqual(["q_a", "q_c"]);
    expect(simulate(f, {}).requiredQuestions).toEqual(["q_a"]);
  });

  test("a malformed condition hides the question instead of throwing", () => {
    const f = form([t("q_a", { show_if: "q_zz ==" })]);
    expect(simulate(f, {}).visibleQuestions).toEqual([]);
  });

  test("simulate does not mutate its inputs", () => {
    const f = form([t("q_a")]);
    const before = structuredClone(f);
    simulate(f, { q_a: "x" });
    expect(f).toEqual(before);
  });
});
