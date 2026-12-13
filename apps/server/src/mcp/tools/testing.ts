import { simulate } from "@survey-harness/engine";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { getForm } from "../../domain/forms";
import { getDraftStatus, type DraftStatus } from "../../domain/status";
import { deleteTestCase, runDraftTests, testsLine, upsertTestCase } from "../../domain/test-cases";
import { principalOf, type ToolModule } from "../context";

const text = (value: unknown): CallToolResult => ({
  content: [
    { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) },
  ],
});
const toolError = (value: unknown): CallToolResult => ({ ...text(value), isError: true });

const NOT_FOUND = toolError({
  error: "form_not_found",
  suggested_fix:
    "No Form with this formId exists in the admin's workspace. Use the formId returned by create_form.",
});

const formId = z.string().describe("The formId returned by create_form.");

const TEST_FIRST = `Write test cases from the admin's OWN words BEFORE building questions, and confirm them with the admin. If a term is vague ('low score', 'recent', 'expensive'), ask what exact value or threshold they mean (is 2 a low score?) instead of guessing. Publishing is blocked until every test passes and every Condition is covered (made true by at least one test and false by at least one test).`;

const AnswersInput = z
  .record(z.string(), z.any())
  .describe(
    "Answers keyed by question id: the option value (string) for single_choice, a number for number questions, a string for text. Omit a question to leave it unanswered.",
  );

const ids = z.array(z.string());
const ExpectInput = z
  .strictObject({
    visible: ids.optional().describe("Question ids that must be visible."),
    hidden: ids.optional().describe("Question ids that must be hidden."),
    required: ids.optional().describe("EXACTLY these visible questions must be required."),
    options: z
      .record(z.string(), ids)
      .optional()
      .describe("Per question id: EXACTLY these option values must be visible."),
  })
  .describe("What must hold for these answers.");

const summarize = (status: DraftStatus) => ({
  summary: testsLine(status),
  results: status.tests.results,
  uncovered_conditions: status.tests.uncoveredConditions,
  publishable: status.publishable,
  blockers: status.blockers.map((b) => b.message),
});

export const testingTools: ToolModule = (server, { db }) => {
  server.registerTool(
    "simulate",
    {
      title: "Simulate answers",
      description: `Shows what a respondent would see for the given answers on the Draft: the visible questions (document order), the visible options of each visible choice question, and which visible questions are required. Use it to check Conditions by hand; then freeze the cases you care about with add_test_case. Unknown question ids in answers are ignored (they count as unset).`,
      inputSchema: { formId, answers: AnswersInput },
      annotations: { readOnlyHint: true },
    },
    async ({ formId, answers }, extra) => {
      const p = principalOf(extra.authInfo);
      const form = await getForm(db, p.workspaceId, formId);
      if (!form) return NOT_FOUND;
      const s = simulate(form.document, answers);
      return text({
        visible_questions: s.visibleQuestions,
        visible_options: s.visibleOptions,
        required_questions: s.requiredQuestions,
      });
    },
  );

  server.registerTool(
    "add_test_case",
    {
      title: "Add or replace a test case",
      description: `Stores a test case on the Draft: 'answers' to simulate and 'expect' what must then hold. expect.visible: questions that must be visible; expect.hidden: must be hidden; expect.required: EXACTLY these visible questions are required; expect.options: per question, EXACTLY these option values are visible. Upserts by name: reuse a name to replace that test. Answers and expectations may only mention existing question ids and option values (otherwise you get an error listing the valid ones). Returns the test status. ${TEST_FIRST}`,
      inputSchema: {
        formId,
        name: z
          .string()
          .min(1)
          .describe("A short sentence in the admin's words, e.g. 'rating 2 asks what went wrong'."),
        answers: AnswersInput,
        expect: ExpectInput,
      },
    },
    async ({ formId, name, answers, expect }, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await upsertTestCase(db, {
        workspaceId: p.workspaceId,
        formId,
        testCase: { name, answers, expect },
      });
      if (!result.ok) {
        return result.kind === "not_found"
          ? NOT_FOUND
          : toolError({ error: result.message, suggested_fix: result.suggested_fix });
      }
      return text({ created: result.created, ...summarize(result.status) });
    },
  );

  server.registerTool(
    "delete_test_case",
    {
      title: "Delete a test case",
      description: `Deletes the test case with this exact name. Only delete a test when the admin's requirement changed; do not delete a failing test to make publishing pass - fix the Conditions instead. ${TEST_FIRST}`,
      inputSchema: { formId, name: z.string().min(1).describe("Exact name of the test case.") },
    },
    async ({ formId, name }, extra) => {
      const p = principalOf(extra.authInfo);
      const result = await deleteTestCase(db, { workspaceId: p.workspaceId, formId, name });
      if (!result.ok) {
        return result.kind === "not_found"
          ? NOT_FOUND
          : toolError({
              error: `No test case named "${name}".`,
              suggested_fix: `Existing test names: ${result.names.map((n) => `"${n}"`).join(", ") || "(none)"}. Pass one exactly.`,
            });
      }
      return text(summarize(result.status));
    },
  );

  server.registerTool(
    "run_tests",
    {
      title: "Run the test cases",
      description: `Runs every test case against the Draft. Returns per-test pass/fail; a failing test has a diff (key, expected, actual, message) - fix the Conditions (or the test, if the admin's requirement was misunderstood) and run again. Also returns uncovered_conditions: Conditions that no test made both true and false; add a test case for each side. Publishing is blocked until all tests pass and nothing is uncovered. ${TEST_FIRST}`,
      inputSchema: { formId },
    },
    async ({ formId }, extra) => {
      const p = principalOf(extra.authInfo);
      const status = await runDraftTests(db, { workspaceId: p.workspaceId, formId });
      return status ? text(summarize(status)) : NOT_FOUND;
    },
  );

  server.registerTool(
    "lint_form",
    {
      title: "Lint the Form",
      description: `Validates the Draft and returns the issues grouped by severity (errors, warnings, suggestions; each with code, message, location and suggested_fix) plus the publish blockers (validation errors, no tests, failing tests, uncovered Conditions). Call it after a batch of edits and before asking the admin to publish. Errors and failing tests block publishing; apply each suggested_fix.`,
      inputSchema: { formId },
      annotations: { readOnlyHint: true },
    },
    async ({ formId }, extra) => {
      const p = principalOf(extra.authInfo);
      if (!(await getForm(db, p.workspaceId, formId))) return NOT_FOUND;
      const status = (await getDraftStatus(db, formId))!;
      const by = (severity: string) => status.issues.filter((i) => i.severity === severity);
      return text({
        errors: by("error"),
        warnings: by("warning"),
        suggestions: by("suggestion"),
        tests: testsLine(status),
        publishable: status.publishable,
        blockers: status.blockers.map((b) => b.message),
      });
    },
  );
};
