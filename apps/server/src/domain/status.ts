import {
  parseForm,
  runTests,
  TestCase,
  validate,
  type Form,
  type Issue,
  type RunTestsResult,
} from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

export type DraftStatus = {
  document: Form;
  issues: Issue[];
  tests: RunTestsResult;
  /** No error-severity issue, at least one test, every test passing, every Condition covered. */
  publishable: boolean;
  /** Human-readable reasons publishing is blocked; empty when publishable. */
  blockers: string[];
};

/** Validation and test state of a Form's Draft. Used by the preview page, MCP tools and the publish gate. */
export async function getDraftStatus(db: Database, formId: string): Promise<DraftStatus | null> {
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

  const blockers: string[] = [];
  const errors = issues.filter((issue) => issue.severity === "error").length;
  if (errors > 0) blockers.push(`${errors} validation error(s)`);
  if (testCases.length === 0) blockers.push("no test cases");
  const failing = tests.results.filter((result) => !result.passed).length;
  if (failing > 0) blockers.push(`${failing} failing test(s)`);
  if (tests.uncoveredConditions.length > 0) {
    blockers.push(`${tests.uncoveredConditions.length} Condition(s) without a covering test`);
  }
  return { document, issues, tests, publishable: blockers.length === 0, blockers };
}
