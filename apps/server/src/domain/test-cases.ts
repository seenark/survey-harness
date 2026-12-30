import { walkQuestions, type Form, type TestCase } from "@coforms/engine";
import type { Database } from "@coforms/db";

import { publish } from "../events";
import { recordActivity } from "./activity";
import { getDraftStatus, type DraftStatus } from "./status";

export type TestCaseResult =
  | { ok: true; created: boolean; status: DraftStatus }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "exists" }
  | { ok: false; kind: "invalid"; message: string; suggested_fix: string };

/** Question ids and option values of a Form, to check that a test case talks about real things. */
function referenceCheck(
  form: Form,
  testCase: TestCase,
): { message: string; suggested_fix: string } | null {
  const options = new Map<string, string[] | undefined>();
  walkQuestions(form, (q) => {
    options.set(q.id, "options" in q ? q.options.map((o) => o.value) : undefined);
  });
  const known = [...options.keys()];
  const unknown = (ids: string[], where: string) => {
    const bad = ids.filter((id) => !options.has(id));
    if (bad.length === 0) return null;
    return {
      message: `${where} references unknown question(s): ${bad.join(", ")}.`,
      suggested_fix: `Use only existing question ids: ${known.join(", ") || "(the Form has no questions yet; add them first)"}. Call get_form to see them.`,
    };
  };
  const expect = testCase.expect;
  return (
    unknown(Object.keys(testCase.answers), "answers") ??
    unknown(expect.visible ?? [], "expect.visible") ??
    unknown(expect.hidden ?? [], "expect.hidden") ??
    unknown(expect.required ?? [], "expect.required") ??
    unknown(expect.invalid ?? [], "expect.invalid") ??
    unknown(Object.keys(expect.options ?? {}), "expect.options") ??
    Object.entries(expect.options ?? {}).reduce<{ message: string; suggested_fix: string } | null>(
      (found, [id, values]) => {
        if (found) return found;
        const declared = options.get(id);
        if (!declared) {
          return {
            message: `expect.options lists ${id}, which has no options (only single_choice, multi_choice, dropdown and ranking questions do).`,
            suggested_fix: `Remove ${id} from expect.options or point it at a question with options.`,
          };
        }
        const bad = values.filter((v) => !declared.includes(v));
        return bad.length === 0
          ? null
          : {
              message: `expect.options.${id} lists unknown option value(s): ${bad.join(", ")}.`,
              suggested_fix: `Valid option values of ${id}: ${declared.join(", ")}.`,
            };
      },
      null,
    )
  );
}

export const testsLine = (status: DraftStatus) => {
  const passing = status.tests.results.filter((r) => r.passed).length;
  const uncovered = status.tests.uncoveredConditions.length;
  return `tests ${passing}/${status.tests.results.length} passing${uncovered > 0 ? `, ${uncovered} Condition(s) uncovered` : ""}`;
};

/** Creates or replaces (by name) a test case of the Draft; `createOnly` refuses a taken name. */
export async function upsertTestCase(
  db: Database,
  input: {
    workspaceId: string;
    formId: string;
    testCase: TestCase;
    fromTry?: boolean;
    createOnly?: boolean;
  },
): Promise<TestCaseResult> {
  const { workspaceId, formId, testCase } = input;
  const owned = await db.form.findFirst({
    where: { id: formId, workspaceId },
    include: { draft: true },
  });
  if (!owned?.draft) return { ok: false, kind: "not_found" };
  const status = await getDraftStatus(db, formId);
  if (!status) return { ok: false, kind: "not_found" };
  const problem = referenceCheck(status.document, testCase);
  if (problem) return { ok: false, kind: "invalid", ...problem };

  const data = { answers: testCase.answers as object, expect: testCase.expect as object };
  const row = { formId, name: testCase.name, ...data };
  let existing = false;
  if (input.createOnly) {
    // One statement, so the unique (formId, name) decides between concurrent saves.
    const { count } = await db.testCase.createMany({ data: row, skipDuplicates: true });
    if (count === 0) return { ok: false, kind: "exists" };
  } else {
    const found = await db.testCase.findUnique({
      where: { formId_name: { formId, name: testCase.name } },
    });
    existing = found !== null;
    if (found) await db.testCase.update({ where: { id: found.id }, data });
    else await db.testCase.create({ data: row });
  }
  publish(formId, { type: "tests_changed" });
  await recordActivity(
    db,
    formId,
    input.fromTry ? "test_saved_from_try" : existing ? "test_updated" : "test_added",
    { name: testCase.name },
  );
  return { ok: true, created: !existing, status: (await getDraftStatus(db, formId))! };
}

export type DeleteTestResult =
  | { ok: true; status: DraftStatus }
  | { ok: false; kind: "not_found" }
  | { ok: false; kind: "unknown_test"; names: string[] };

export async function deleteTestCase(
  db: Database,
  input: { workspaceId: string; formId: string; name: string },
): Promise<DeleteTestResult> {
  const { workspaceId, formId, name } = input;
  const owned = await db.form.findFirst({
    where: { id: formId, workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" };
  const removed = await db.testCase.deleteMany({ where: { formId, name } });
  if (removed.count === 0) {
    const all = await db.testCase.findMany({ where: { formId }, select: { name: true } });
    return { ok: false, kind: "unknown_test", names: all.map((t) => t.name) };
  }
  publish(formId, { type: "tests_changed" });
  await recordActivity(db, formId, "test_deleted", { name });
  const status = await getDraftStatus(db, formId);
  return { ok: true, status: status! };
}

/** Runs the Draft's tests, records the outcome line and tells the Form's open pages. */
export async function runDraftTests(
  db: Database,
  input: { workspaceId: string; formId: string },
): Promise<DraftStatus | null> {
  const owned = await db.form.findFirst({
    where: { id: input.formId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!owned) return null;
  const status = await getDraftStatus(db, input.formId);
  if (!status) return null;
  const passing = status.tests.results.filter((r) => r.passed).length;
  await recordActivity(db, input.formId, "tests_run", {
    passing,
    total: status.tests.results.length,
  });
  publish(input.formId, { type: "tests_changed" });
  return status;
}
