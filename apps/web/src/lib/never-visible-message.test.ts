import { expect, test } from "bun:test";

import { formatIssue } from "./messages";

test("an uncertain never-visible warning does not claim the question never shows", () => {
  const { title } = formatIssue({
    code: "question_never_visible",
    severity: "warning",
    message: "EN",
    params: { questionId: "q_t", uncertain: true },
  });
  expect(title).toBe("ยังไม่พบคำตอบที่ทำให้ข้อนี้แสดง ลองตรวจเงื่อนไขอีกครั้ง");
});
