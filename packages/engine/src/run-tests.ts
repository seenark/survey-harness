import { z } from "zod";
import type { Answers, Form } from "./schema";
import { simulateWithHooks, type ConditionField, type ConditionSite } from "./simulate";
import { reachableOutcomes } from "./validate/explore";
import { buildModel } from "./validate/model";
import { walkQuestions } from "./tree";

export type TestCase = {
  name: string;
  answers: Answers;
  expect: {
    /** Every listed question must be visible. */
    visible?: string[];
    /** Every listed question must be hidden. */
    hidden?: string[];
    /** Exactly these visible questions must be required. */
    required?: string[];
    /** Per question: exactly these option values must be visible (order ignored). */
    options?: Record<string, string[]>;
    /** Exactly these questions must fail at least one Validation rule (order ignored). */
    invalid?: string[];
  };
};

/** Zod twin of `TestCase`, for callers that receive test cases as JSON. */
export const TestCase: z.ZodType<TestCase> = z.strictObject({
  name: z.string().min(1),
  answers: z.record(z.string(), z.any()),
  expect: z.strictObject({
    visible: z.array(z.string()).optional(),
    hidden: z.array(z.string()).optional(),
    required: z.array(z.string()).optional(),
    options: z.record(z.string(), z.array(z.string())).optional(),
    invalid: z.array(z.string()).optional(),
  }),
});

export type TestDiff = {
  key: "visible" | "hidden" | "required" | "options" | "invalid";
  /** Set for `options` entries. */
  questionId?: string;
  /** What the test expected: the listed ids / option values. */
  expected: string[];
  /**
   * What actually happened. `visible`: all visible questions; `hidden`: all hidden questions;
   * `required`: all required questions; `invalid`: all questions failing a rule; `options`: that question's visible options (empty when hidden).
   */
  actual: string[];
  message: string;
};

export type TestResult = { name: string; passed: boolean; diff: TestDiff[] };

export type UncoveredCondition = {
  questionId: string;
  optionValue?: string;
  field: ConditionField;
  condition: string;
  /** The reachable outcome no test exercises (`true` when neither is, since true is checked first). */
  missing: "true" | "false";
};

export type RunTestsResult = {
  results: TestResult[];
  /** Conditions no test made true at least once and false at least once. */
  uncoveredConditions: UncoveredCondition[];
};

const names = (ids: readonly string[]) => ids.map((i) => `"${i}"`).join(", ");
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

const siteKey = (s: Pick<ConditionSite, "questionId" | "optionValue" | "field">) =>
  `${s.questionId}\u0000${s.optionValue ?? ""}\u0000${s.field}`;

/**
 * Runs each test case through `simulate` and checks its expectations. A Condition is
 * covered when, across the tests, it was evaluated to true at least once and to false at least once.
 * A Condition is only evaluated when its question is reached (parent visible, own `show_if` true for `required_if`).
 */
export function runTests(form: Form, testCases: readonly TestCase[]): RunTestsResult {
  const allIds: string[] = [];
  walkQuestions(form, (q) => allIds.push(q.id));

  const seen = new Map<string, { t: boolean; f: boolean }>();
  const results: TestResult[] = [];

  for (const tc of testCases) {
    const sim = simulateWithHooks(form, tc.answers, {
      onCondition(site, result) {
        const k = siteKey(site);
        const s = seen.get(k) ?? { t: false, f: false };
        if (result) s.t = true;
        else s.f = true;
        seen.set(k, s);
      },
    });
    const visible = new Set(sim.visibleQuestions);
    const hiddenAll = allIds.filter((id) => !visible.has(id));
    const diff: TestDiff[] = [];
    const { expect: ex } = tc;

    if (ex.visible) {
      const missing = ex.visible.filter((id) => !visible.has(id));
      if (missing.length > 0) {
        diff.push({
          key: "visible",
          expected: ex.visible,
          actual: sim.visibleQuestions,
          message: `Expected visible but hidden: ${names(missing)}`,
        });
      }
    }
    if (ex.hidden) {
      const shown = ex.hidden.filter((id) => visible.has(id));
      if (shown.length > 0) {
        diff.push({
          key: "hidden",
          expected: ex.hidden,
          actual: hiddenAll,
          message: `Expected hidden but visible: ${names(shown)}`,
        });
      }
    }
    if (ex.required && !sameSet(ex.required, sim.requiredQuestions)) {
      diff.push({
        key: "required",
        expected: ex.required,
        actual: sim.requiredQuestions,
        message: `Required questions differ. Expected: ${names(ex.required)}; actual: ${names(sim.requiredQuestions)}`,
      });
    }
    const failing = Object.keys(sim.failedRules);
    if (ex.invalid && !sameSet(ex.invalid, failing)) {
      diff.push({
        key: "invalid",
        expected: ex.invalid,
        actual: failing,
        message: `Questions failing a Validation rule differ. Expected: ${names(ex.invalid)}; actual: ${names(failing)}`,
      });
    }
    for (const [questionId, expected] of Object.entries(ex.options ?? {})) {
      const actual = sim.visibleOptions[questionId] ?? [];
      if (!sameSet(expected, actual)) {
        diff.push({
          key: "options",
          questionId,
          expected,
          actual,
          message: `Visible options of "${questionId}" differ. Expected: ${names(expected)}; actual: ${names(actual)}`,
        });
      }
    }
    results.push({ name: tc.name, passed: diff.length === 0, diff });
  }

  // Every outcome reachable in explored states must be exercised. If exploration was capped
  // it may have missed outcomes, so both are required.
  const { outcomes: reachable, capped } = reachableOutcomes(form, buildModel(form), siteKey);
  const uncoveredConditions: UncoveredCondition[] = [];
  const consider = (site: ConditionSite) => {
    const k = siteKey(site);
    const s = seen.get(k);
    const r = capped ? { t: true, f: true } : (reachable.get(k) ?? { t: false, f: false });
    const missing: UncoveredCondition["missing"] | undefined =
      r.t && !s?.t ? "true" : r.f && !s?.f ? "false" : undefined;
    if (missing) uncoveredConditions.push({ ...site, missing });
  };
  for (const g of buildModel(form).gates) {
    consider({ questionId: g.id, field: "show_if", condition: g.show_if });
  }
  walkQuestions(form, (q) => {
    if (q.show_if !== undefined) {
      consider({ questionId: q.id, field: "show_if", condition: q.show_if });
    }
    if (q.required_if !== undefined) {
      consider({ questionId: q.id, field: "required_if", condition: q.required_if });
    }
    if ("options" in q) {
      for (const o of q.options) {
        if (o.show_if !== undefined) {
          consider({
            questionId: q.id,
            optionValue: o.value,
            field: "show_if",
            condition: o.show_if,
          });
        }
      }
    }
  });

  return { results, uncoveredConditions };
}
