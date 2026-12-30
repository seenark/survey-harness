import { describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";

import { toCsv, toXlsx, type ResponsesTable } from "./responses-table";

const kept = ["-2", "-0.5", "+5", "+66812345678", "[signature]"];
const guarded = ["+1+cmd|' /C calc'!A0", "-2+3", "=1", "@a", "-", "-2\n=1", "\t1", "\r1", "\n=1"];

const table = (values: string[]): ResponsesTable => ({
  columns: values.map((label, i) => ({ key: `q_${i}`, label })),
  rows: [{ id: "r", cells: values.map((text) => ({ text })) }],
  total: 1,
  nextCursor: null,
});

describe("export formula guard", () => {
  const values = [...kept, ...guarded];
  const expected = [...kept, ...guarded.map((v) => `'${v}`)];

  test("CSV", () => {
    const line = expected
      .map((v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v))
      .join(",");
    expect(toCsv(table(values))).toBe(`\uFEFF${line}\r\n${line}\r\n`);
  });

  test("XLSX, headings included", async () => {
    // Carriage returns do not survive the XML round trip.
    const plain = values.filter((v) => !v.includes("\r"));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await toXlsx(table(plain))).buffer as ArrayBuffer);
    const read = (n: number) => (workbook.worksheets[0]!.getRow(n).values as unknown[]).slice(1);
    const want = expected.filter((v) => !v.includes("\r"));
    expect(read(1)).toEqual(want);
    expect(read(2)).toEqual(want);
  });
});
