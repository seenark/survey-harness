import { describe, expect, test } from "bun:test";
import { getSkill, searchSkills } from "./index";

const HANDLES = [
  "reference/items",
  "reference/questions",
  "reference/conditions",
  "reference/validations",
  "reference/rich_text",
  "reference/layout",
  "reference/images",
  "reference/testing",
  "workflow/build-a-form",
  "workflow/large-forms",
  "workflow/images-and-uploads",
  "workflow/before-publish",
  "pattern/other-specify",
  "pattern/evidence-per-option",
  "pattern/known-unknown-number",
  "pattern/likert-matrix",
  "pattern/thai-formats",
  "pattern/satisfaction-survey",
  "pattern/registration",
  "pattern/organisation-assessment",
];

describe("skills", () => {
  test("every handle resolves and has kind and summary", () => {
    for (const handle of HANDLES) {
      const text = getSkill(handle);
      expect(text, handle).toBeTruthy();
      const hit = searchSkills(handle).find((s) => s.handle === handle);
      expect(hit?.kind as string | undefined).toBe(handle.split("/")[0]!);
      expect(hit?.summary.length).toBeGreaterThan(10);
    }
  });

  test.each([
    ["thai postcode", "pattern/thai-formats"],
    ["large assessment", "workflow/large-forms"],
    ["cover image", "reference/images"],
  ])("search %p finds %p in the top results", (query, handle) => {
    const results = searchSkills(query);
    expect(results.length).toBeLessThanOrEqual(5);
    expect(results.map((r) => r.handle)).toContain(handle);
  });

  test("empty query returns workflow skills", () => {
    const results = searchSkills("  ");
    expect(results.length).toBe(4);
    expect(results.every((r) => r.kind === "workflow")).toBe(true);
  });

  test("unknown handle and nonsense query", () => {
    expect(getSkill("nope/none")).toBeUndefined();
    expect(searchSkills("zzzqqq")).toEqual([]);
  });
});
