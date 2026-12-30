import { describe, expect, test } from "bun:test";

import { answerText, appendPage, type ResponsesPage } from "./responses-api";

const page = (keys: string[], id: string): ResponsesPage => ({
  columns: keys.map((key) => ({ key, label: key })),
  rows: [{ id, cells: [] }],
  total: 2,
  nextCursor: null,
});

describe("loading more Responses", () => {
  test("appends a page with the same columns", () => {
    const merged = appendPage(page(["a"], "1"), page(["a"], "2"));
    expect(merged?.rows.map((r) => r.id)).toEqual(["1", "2"]);
  });

  test("asks for a reload when the columns differ", () => {
    expect(appendPage(page(["a"], "1"), page(["a", "b"], "2"))).toBeNull();
    expect(appendPage(page(["a"], "1"), page(["b"], "2"))).toBeNull();
  });
});

test("consent and signatures read in Thai", () => {
  expect(answerText({ text: "Yes", mark: "accepted" })).toBe("ยอมรับ");
  expect(answerText({ text: "No", mark: "declined" })).toBe("ไม่ยอมรับ");
  expect(answerText({ text: "[signature]", mark: "signed" })).toBe("ลงชื่อแล้ว");
  expect(answerText({ text: "Yes" })).toBe("Yes");
});
