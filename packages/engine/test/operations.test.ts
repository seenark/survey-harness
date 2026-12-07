import { describe, expect, test } from "bun:test";
import { applyOperation, parseForm, type Form } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const car = load(carServiceForm);
const q = (id: string, extra: object = {}) => ({ id, type: "text" as const, title: id, ...extra });

describe("applyOperation add_question", () => {
  test("appends to a section and returns a new valid Form without mutating the input", () => {
    const before = structuredClone(car);
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      question: q("q_plate"),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.form.sections[0]?.questions.map((x) => x.id)).toEqual([
      "q_fuel",
      "q_service",
      "q_non_ev_tip",
      "q_plate",
    ]);
    expect(car).toEqual(before);
    expect(parseForm(r.form).ok).toBe(true);
  });

  test("inserts at an index", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      index: 1,
      question: q("q_plate"),
    });
    expect(r.ok && r.form.sections[0]?.questions.map((x) => x.id)).toEqual([
      "q_fuel",
      "q_plate",
      "q_service",
      "q_non_ev_tip",
    ]);
  });

  test("adds as a child of a question, at any depth", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "q_photo_note",
      question: q("q_deep"),
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.stringify(r.form);
    expect(json).toContain('"children":[{"id":"q_deep"');
  });

  test("rejects a duplicate id with a suggested fix", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      question: q("q_rating"),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain("q_rating");
    expect(r.error.suggested_fix.length).toBeGreaterThan(0);
  });

  test("rejects an id duplicated inside the new question's own children", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      question: q("q_x", { children: [q("q_x")] }),
    });
    expect(r.ok).toBe(false);
  });

  test("rejects an unknown parent and names the candidates", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_nope",
      question: q("q_new"),
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.message).toContain("s_nope");
    expect(r.error.suggested_fix).toContain("s_vehicle");
  });

  test("rejects an out of range index", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      index: 99,
      question: q("q_new"),
    });
    expect(r.ok).toBe(false);
  });

  test("rejects an invalid question with the reason", () => {
    const r = applyOperation(car, {
      type: "add_question",
      parentId: "s_vehicle",
      question: { id: "BadId", type: "text", title: "x" } as never,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain("id");
  });
});
