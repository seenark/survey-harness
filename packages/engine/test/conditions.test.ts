import { describe, expect, test } from "bun:test";
import { compileCondition, conditionReferences, evaluateCondition, walkExpr } from "../src/index";

describe("evaluateCondition", () => {
  test("compares answers", () => {
    expect(evaluateCondition("q_fuel == 'ev'", { q_fuel: "ev" })).toBe(true);
    expect(evaluateCondition("q_fuel == 'ev'", { q_fuel: "petrol" })).toBe(false);
  });

  test("&& and || absorb an unset question when the other side decides", () => {
    expect(evaluateCondition("q_a == 'x' || q_b == 'y'", { q_b: "y" })).toBe(true);
    expect(evaluateCondition("q_b == 'y' || q_a == 'x'", { q_b: "y" })).toBe(true);
    expect(evaluateCondition("q_a == 'x' && q_b == 'y'", { q_b: "n" })).toBe(false);
    // `!` over the same unset is still an error, so the whole Condition is false
    expect(evaluateCondition("!(q_a == 'x') || q_b == 'y'", { q_b: "y" })).toBe(true);
  });

  test("a final error result is false, including under negation", () => {
    expect(evaluateCondition("q_a == 'x'", {})).toBe(false);
    expect(evaluateCondition("!(q_a == 'x')", {})).toBe(false);
    expect(evaluateCondition("!(q_a == 'x')", { q_a: "y" })).toBe(true);
    expect(evaluateCondition("q_a == 'x' || q_b == 'y'", {})).toBe(false);
  });

  test("never throws on malformed input or non-boolean results", () => {
    expect(evaluateCondition("q_a ==", { q_a: "x" })).toBe(false);
    expect(evaluateCondition("q_a", { q_a: "x" })).toBe(false);
    expect(evaluateCondition("q_a > 'x'", { q_a: 3 })).toBe(false);
    expect(evaluateCondition("", {})).toBe(false);
  });

  test("has() tests whether a question is answered", () => {
    expect(evaluateCondition("has(q_a)", {})).toBe(false);
    expect(evaluateCondition("has(q_a)", { q_a: "x" })).toBe(true);
    expect(evaluateCondition("has(q_a)", { q_a: "" })).toBe(false);
    expect(evaluateCondition("has(q_a)", { q_a: [] })).toBe(false);
    expect(evaluateCondition("has(q_a)", { q_a: 0 })).toBe(true);
    expect(evaluateCondition("!has(q_a)", {})).toBe(true);
    expect(evaluateCondition("has(q_a) && q_a == 'x'", { q_a: "x" })).toBe(true);
    expect(evaluateCondition("!has(q_a) || q_a == 'x'", {})).toBe(true);
  });

  test("numeric boundary: <= 2 holds for 2, not for 2.5 or 3", () => {
    expect(evaluateCondition("q_rating <= 2", { q_rating: 2 })).toBe(true);
    expect(evaluateCondition("q_rating <= 2", { q_rating: 1 })).toBe(true);
    expect(evaluateCondition("q_rating <= 2", { q_rating: 2.5 })).toBe(false);
    expect(evaluateCondition("q_rating <= 2", { q_rating: 3 })).toBe(false);
    expect(evaluateCondition("q_rating <= 2", { q_rating: 2n })).toBe(true);
    expect(evaluateCondition("q_rating < 2.5 && q_rating >= 2", { q_rating: 2 })).toBe(true);
    expect(evaluateCondition("q_rating == 2", { q_rating: 2 })).toBe(true);
  });

  test("in works on lists and literals", () => {
    expect(evaluateCondition("'a' in q_multi", { q_multi: ["a", "b"] })).toBe(true);
    expect(evaluateCondition("'c' in q_multi", { q_multi: ["a", "b"] })).toBe(false);
    expect(evaluateCondition("q_fuel in ['ev', 'hybrid']", { q_fuel: "ev" })).toBe(true);
  });

  test("a string literal that looks like has() is not rewritten", () => {
    expect(evaluateCondition("q_a == 'has(q_b)'", { q_a: "has(q_b)" })).toBe(true);
  });
});

describe("compileCondition", () => {
  test("reports syntax errors with a position", () => {
    const r = compileCondition("q_a == 'x' ||");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.line).toBe(1);
      expect(r.error.column).toBeGreaterThan(0);
      expect(r.error.message.length).toBeGreaterThan(0);
    }
  });

  test("accepts valid conditions", () => {
    expect(compileCondition("q_rating <= 2 && q_fuel == 'ev'").ok).toBe(true);
  });
});

describe("conditionReferences", () => {
  test("lists question IDs once each, in order of appearance, including has()", () => {
    expect(
      conditionReferences("q_rating <= 2 && (q_fuel == 'ev' || has(q_rating)) && !has(q_x)"),
    ).toEqual(["q_rating", "q_fuel", "q_x"]);
  });

  test("returns an empty list for unparseable input", () => {
    expect(conditionReferences("q_a ==")).toEqual([]);
  });

  test("walkExpr visits every node of the parsed AST", () => {
    const c = compileCondition("q_a == 'x' && has(q_b)");
    if (!c.ok) throw new Error("expected ok");
    const idents: string[] = [];
    walkExpr(c.condition.ast, (e) => {
      if (e.exprKind.case === "identExpr") idents.push(e.exprKind.value.name);
    });
    expect(idents).toEqual(["q_a", "q_b"]);
  });
});
