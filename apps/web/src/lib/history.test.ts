import { expect, test } from "bun:test";

import { extraActivity } from "./history";
import { formatOperation } from "./messages";

const entry = (kind: string) => ({ id: kind, kind, params: {}, message: kind, createdAt: "" });

test("a revert is said once, by the Revision", () => {
  const activity = [entry("revert"), entry("condition_gap")];
  expect(extraActivity({ activity }).map((a) => a.kind)).toEqual(["condition_gap"]);
});

test("history names a Section and an option's question by title", () => {
  const titles = new Map([
    ["s_a", "ข้อมูลรถ"],
    ["q_a", "เชื้อเพลิง"],
  ]);
  expect(formatOperation({ type: "delete_item", ids: ["s_a"] }, titles)).toBe("ลบส่วน “ข้อมูลรถ”");
  const condition = {
    type: "set_condition",
    ids: ["q_a"],
    detail: { field: "show_if", path: "q_a.options[ev]", set: true },
  };
  expect(formatOperation(condition, titles)).toBe("ตั้งเงื่อนไขการแสดงของตัวเลือก ev ในคำถาม “เชื้อเพลิง”");
});
