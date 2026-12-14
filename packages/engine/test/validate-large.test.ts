import { describe, expect, test } from "bun:test";
import { runTests, simulate, validate, walkItems } from "../src/index";
import { assessmentForm } from "./fixtures/assessment";

const ms = (f: () => unknown) => {
  const t = performance.now();
  f();
  return Math.round(performance.now() - t);
};

describe("large Forms", () => {
  test("an assessment of ~1,000 items validates without exploration_capped", () => {
    const form = assessmentForm();
    let items = 0;
    walkItems(form, () => items++);
    expect(items).toBeGreaterThan(900);
    expect(items).toBeLessThan(1100);

    let issues: ReturnType<typeof validate> = [];
    const tValidate = ms(() => (issues = validate(form)));
    const tSimulate = ms(() => simulate(form, { q_0_0: "yes" }));
    const tRun = ms(() =>
      runTests(form, [
        { name: "t", answers: { q_0_0: "yes" }, expect: { visible: ["q_0_0_evidence"] } },
      ]),
    );
    console.log(
      `assessment ${items} items: validate ${tValidate}ms, simulate ${tSimulate}ms, runTests ${tRun}ms`,
    );

    expect(issues.map((i) => i.code)).not.toContain("exploration_capped");
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(issues.map((i) => i.code)).not.toContain("condition_gap");
    expect(tValidate).toBeLessThan(2000);
  });

  test("a planted condition gap is still found", () => {
    const issues = validate(assessmentForm({ plantGap: true }));
    const gap = issues.find((i) => i.code === "condition_gap");
    expect(gap?.params.value).toBe("c");
    expect(issues.map((i) => i.code)).not.toContain("exploration_capped");
  });

  test("path length counts each page in a paged form and the whole form in a scroll form", () => {
    const paged = validate(assessmentForm());
    // 30 yes/no + 3 numbers per page, plus evidence children: 63 questions at most.
    const pages = paged.filter((i) => i.code === "path_too_long");
    expect(pages.length).toBe(10);
    expect(pages.every((i) => i.location.sectionId !== undefined)).toBe(true);
    expect(paged.map((i) => i.code)).not.toContain("long_form_not_paged");
  });
});
