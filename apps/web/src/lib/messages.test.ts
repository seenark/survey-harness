import { describe, expect, test } from "bun:test";
import { ISSUE_CODES, parseForm, type Form } from "@coforms/engine";
import { readFileSync } from "node:fs";

import {
  ACTIVITY_KINDS,
  BLOCKER_CODES,
  ISSUE_LABELS,
  ISSUE_TITLE_CODES,
  formatActivity,
  formatBlocker,
  formatCondition,
  formatOperation,
  formatIssue,
  NO_WORKSPACE_CODE,
  NO_WORKSPACE_MCP_MESSAGE,
  NO_WORKSPACE_MESSAGE,
} from "./messages";

const THAI = /[฀-๿]/;
const sorted = (xs: readonly string[]) => [...xs].sort();

describe("catalogue coverage", () => {
  test("every engine Issue code has a title and an activity label", () => {
    expect(sorted(ISSUE_TITLE_CODES())).toEqual(sorted(ISSUE_CODES));
    expect(sorted(Object.keys(ISSUE_LABELS))).toEqual(sorted(ISSUE_CODES));
    for (const code of ISSUE_CODES) {
      const { title } = formatIssue({ code, severity: "error", message: "EN", params: {} });
      expect(title).toMatch(THAI);
    }
  });

  test("every blocker code is Thai", () => {
    for (const code of BLOCKER_CODES) {
      expect(formatBlocker({ code, params: { count: 2 }, message: "EN" })).toMatch(THAI);
    }
    expect(formatBlocker({ code: "other", params: {}, message: "EN" })).toBe("EN");
  });

  test("ACTIVITY_KINDS matches the server's renderActivity cases", () => {
    const source = readFileSync(
      new URL("../../../server/src/domain/activity.ts", import.meta.url),
      "utf8",
    );
    const kinds = [...source.matchAll(/case "([a-z_]+)":/g)].map((m) => m[1]!);
    expect(sorted(ACTIVITY_KINDS)).toEqual(sorted(kinds));
    for (const kind of [...ACTIVITY_KINDS, ...ISSUE_CODES]) {
      expect(formatActivity({ kind, params: {}, message: "EN" })).toMatch(THAI);
    }
  });
});

describe("account errors", () => {
  test("the no-workspace code has Thai text for the admin shell and for MCP consent", () => {
    expect(NO_WORKSPACE_CODE).toBe("no_workspace");
    expect(NO_WORKSPACE_MESSAGE).toMatch(THAI);
    expect(NO_WORKSPACE_MCP_MESSAGE).toMatch(THAI);
  });
});

describe("question titles", () => {
  const titles = new Map([["q_a", "ให้คะแนนบริการ"]]);
  const add = { type: "add_item", ids: ["q_a"] };
  test("uses the title when known, the id otherwise", () => {
    expect(formatOperation(add, titles)).toBe("เพิ่มคำถาม “ให้คะแนนบริการ”");
    expect(formatOperation({ type: "add_item", ids: ["q_gone"] }, titles)).toBe("เพิ่มข้อ q_gone");
    expect(formatOperation(add)).toBe("เพิ่มข้อ q_a");
  });
  test("activity falls back the same way", () => {
    const a = { kind: "comment", params: { questionId: "q_a" } };
    expect(formatActivity(a, titles)).toBe("เพิ่มความเห็น ที่ ให้คะแนนบริการ");
    expect(formatActivity(a)).toBe("เพิ่มความเห็น ที่ q_a");
  });
});

const parsed = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_a",
      title: "A",
      items: [
        {
          id: "q_fuel",
          type: "single_choice",
          title: "เชื้อเพลิง",
          options: [
            { value: "ev", label: "ไฟฟ้า" },
            { value: "petrol", label: "เบนซิน" },
          ],
        },
        { id: "q_rating", type: "number", title: "คะแนน" },
        {
          id: "q_issues",
          type: "multi_choice",
          title: "ปัญหา",
          options: [{ value: "late", label: "ช้า" }],
        },
      ],
    },
  ],
});
if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
const form: Form = parsed.form;
const text = (src: string) => formatCondition(form, src).text;

describe("formatCondition", () => {
  test("phrases comparisons with titles and option labels", () => {
    expect(text(`q_fuel == "ev"`)).toBe("เชื้อเพลิง คือ ไฟฟ้า");
    expect(text(`q_fuel != "ev"`)).toBe("เชื้อเพลิง ไม่ใช่ ไฟฟ้า");
    expect(text("q_rating <= 3")).toBe("คะแนน ≤ 3");
    expect(text("3 < q_rating")).toBe("คะแนน > 3");
  });

  test("phrases membership, answered and contains", () => {
    expect(text(`q_fuel in ["ev", "petrol"]`)).toBe("เชื้อเพลิง คือ ไฟฟ้า หรือ เบนซิน");
    expect(text("has(q_rating)")).toBe("ตอบ คะแนน แล้ว");
    expect(text(`"late" in q_issues`)).toBe("ปัญหา เลือก ช้า อยู่ด้วย");
  });

  test("combines with และ / หรือ / ไม่ and parenthesises nesting", () => {
    expect(text(`q_fuel == "ev" && q_rating >= 4`)).toBe("เชื้อเพลิง คือ ไฟฟ้า และ คะแนน ≥ 4");
    expect(text(`q_rating < 2 || (q_fuel == "ev" && q_rating > 4)`)).toBe(
      "คะแนน < 2 หรือ (เชื้อเพลิง คือ ไฟฟ้า และ คะแนน > 4)",
    );
    expect(text(`!(q_fuel == "ev")`)).toBe("ไม่ (เชื้อเพลิง คือ ไฟฟ้า)");
  });

  test("falls back to the raw source outside the supported subset", () => {
    const r = formatCondition(form, "size(q_issues) > 1");
    expect(r).toEqual({ text: "size(q_issues) > 1", raw: "size(q_issues) > 1", ok: false });
  });
});
