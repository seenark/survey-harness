import {
  parseForm,
  runTests,
  TestCase,
  validate,
  type Form,
  type Issue,
  type RunTestsResult,
} from "@coforms/engine";
import type { Database } from "@coforms/db";

export type Blocker = {
  code: "validation_errors" | "no_test_cases" | "failing_tests" | "uncovered_conditions";
  params: { count: number; questionIds?: string[]; testCaseIds?: string[] };
  /** English, for MCP clients. */
  message: string;
};

export type DraftStatus = {
  document: Form;
  issues: Issue[];
  tests: RunTestsResult;
  /** Test case id by name, for the results in `tests`. */
  testCaseIds: Record<string, string>;
  /** No error-severity issue, at least one test, every test passing, every Condition covered. */
  publishable: boolean;
  /** Reasons publishing is blocked; empty when publishable. */
  blockers: Blocker[];
};

const unique = (ids: (string | undefined)[]) => [...new Set(ids.filter((id) => id !== undefined))];

/** Validation and test state of a Form's Draft. Used by the readiness sheet, MCP tools and the publish gate. */
export async function getDraftStatus(
  db: Pick<Database, "draft" | "testCase">,
  formId: string,
): Promise<DraftStatus | null> {
  const draft = await db.draft.findUnique({ where: { formId } });
  if (!draft) return null;
  const parsed = parseForm(draft.document);
  if (!parsed.ok)
    throw new Error(`Stored Draft is not a valid Form: ${JSON.stringify(parsed.errors)}`);
  const document = parsed.form;

  const rows = await db.testCase.findMany({ where: { formId }, orderBy: { createdAt: "asc" } });
  const testCases = rows.map((row) =>
    TestCase.parse({ name: row.name, answers: row.answers, expect: row.expect }),
  );
  const issues = validate(document);
  const tests = runTests(document, testCases);
  const testCaseIds = Object.fromEntries(rows.map((row) => [row.name, row.id]));

  const blockers: Blocker[] = [];
  const errors = issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) {
    blockers.push({
      code: "validation_errors",
      params: {
        count: errors.length,
        questionIds: unique(errors.map((issue) => issue.location.questionId)),
      },
      message: `${errors.length} validation error(s)`,
    });
  }
  if (testCases.length === 0) {
    blockers.push({ code: "no_test_cases", params: { count: 0 }, message: "no test cases" });
  }
  const failing = tests.results.filter((result) => !result.passed);
  if (failing.length > 0) {
    blockers.push({
      code: "failing_tests",
      params: { count: failing.length, testCaseIds: failing.map((r) => testCaseIds[r.name]!) },
      message: `${failing.length} failing test(s)`,
    });
  }
  if (tests.uncoveredConditions.length > 0) {
    blockers.push({
      code: "uncovered_conditions",
      params: {
        count: tests.uncoveredConditions.length,
        questionIds: unique(tests.uncoveredConditions.map((c) => c.questionId)),
      },
      message: `${tests.uncoveredConditions.length} Condition(s) without a covering test`,
    });
  }
  return { document, issues, tests, testCaseIds, publishable: blockers.length === 0, blockers };
}
