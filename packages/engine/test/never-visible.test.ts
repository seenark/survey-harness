import { describe, expect, test } from "bun:test";
import { parseForm, validate } from "../src/index";
import { branding } from "./fixtures/branding";

const text = (id: string, show_if?: string) => ({
  id,
  type: "text",
  title: id,
  ...(show_if !== undefined && { show_if }),
});
const num = (id: string, extra: object = {}) => ({ id, type: "number", title: id, ...extra });
const multi = (id: string, values: string[], extra: object = {}) => ({
  id,
  type: "multi_choice",
  title: id,
  options: values.map((value) => ({ value, label: value })),
  ...extra,
});
const date = (id: string) => ({ id, type: "datetime", mode: "date", title: id });

function neverVisible(...items: unknown[]) {
  const r = parseForm({
    schemaVersion: 1,
    ...branding,
    title: "T",
    sections: [{ id: "s_a", title: "A", items }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return validate(r.form)
    .filter((i) => i.code === "question_never_visible")
    .map((i) => [i.location.questionId, i.severity]);
}

const letters = ["a", "b", "c"];
const many = Array.from({ length: 12 }, (_, i) => `o${i}`);

describe("never visible: questions some answers show", () => {
  test.each<[string, unknown[]]>([
    ["two choices together", [multi("q_m", letters), text("q_t", "'a' in q_m && 'b' in q_m")]],
    ["one number below another", [num("q_a"), num("q_b"), text("q_t", "q_a < q_b")]],
    ["a date before a literal", [date("q_d"), text("q_t", "q_d < '2026-01-01'")]],
    ["a number between literals", [num("q_n"), text("q_t", "q_n > 1 && q_n < 1.5")]],
    [
      "a number between literals at two decimals",
      [num("q_n", { decimals: 2 }), text("q_t", "q_n > 0.07 && q_n < 0.09")],
    ],
    [
      "three numbers in a row",
      [num("q_a"), num("q_b"), num("q_c"), text("q_t", "q_a < q_b && q_b < q_c && q_c < 0")],
    ],
    ["different texts", [text("q_a"), text("q_b"), text("q_t", "q_a != q_b")]],
  ])("%s", (_, items) => {
    expect(neverVisible(...items)).toEqual([]);
  });
});

describe("never visible: certain", () => {
  test.each<[string, unknown[]]>([
    ["two values of one text", [text("q_q"), text("q_t", "q_q == 'a' && q_q == 'b'")]],
    [
      "no whole number in the gap",
      [num("q_n", { decimals: 0 }), text("q_t", "q_n > 1 && q_n < 2")],
    ],
    [
      "more choices than allowed",
      [multi("q_m", letters, { maxSelections: 1 }), text("q_t", "'a' in q_m && 'b' in q_m")],
    ],
  ])("%s is an error", (_, items) => {
    expect(neverVisible(...items)).toEqual([["q_t", "error"]]);
  });
});

describe("never visible: not certain is a warning", () => {
  test.each<[string, unknown[]]>([
    ["text order", [text("q_q"), text("q_t", "q_q < 'a' && q_q > 'b'")]],
    [
      "too many options to try every selection",
      [multi("q_m", many), text("q_t", "'o1' in q_m && !('o1' in q_m)")],
    ],
    [
      "numbers of different precision",
      [num("q_a", { decimals: 0 }), num("q_b"), text("q_t", "q_a < q_b && q_b < q_a")],
    ],
  ])("%s", (_, items) => {
    expect(neverVisible(...items)).toEqual([["q_t", "warning"]]);
  });
});
