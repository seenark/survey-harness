import { beforeEach, expect, test } from "bun:test";

import { createComment, getOpenFeedback, listComments } from "./domain/comments";
import { applyDraftOperations } from "./domain/forms";
import { getDraftStatus } from "./domain/status";
import { upsertTestCase } from "./domain/test-cases";
import { setupForm } from "./public-test-support";
import { db } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

test("open comments and Test cases follow renames of ids and option values", async () => {
  const { workspace, form } = await setupForm([
    {
      id: "q_fuel",
      type: "single_choice",
      title: "Fuel",
      options: [
        { value: "ev", label: "EV" },
        { value: "petrol", label: "Petrol" },
      ],
    },
    { id: "q_plug", type: "text", title: "Plug", show_if: "q_fuel == 'ev'" },
  ]);
  const target = { workspaceId: workspace.id, formId: form.id };
  await createComment(db, { ...target, kind: "comment", body: "?", questionId: "q_fuel" });
  await createComment(db, { ...target, kind: "wrong_path", body: "!", answers: { q_fuel: "ev" } });
  await upsertTestCase(db, {
    ...target,
    testCase: {
      name: "ev",
      answers: { q_fuel: "ev" },
      expect: { visible: ["q_fuel", "q_plug"], options: { q_fuel: ["ev", "petrol"] } },
    },
  });

  const result = await applyDraftOperations(db, {
    ...target,
    actor: { kind: "admin", label: "test" },
    ops: [
      { type: "rename_id", questionId: "q_fuel", from: "ev", to: "electric" },
      { type: "rename_id", from: "q_fuel", to: "q_power" },
    ],
  });
  expect(result.ok).toBe(true);

  const comments = (await listComments(db, workspace.id, form.id))!;
  expect(comments[0]!.questionId).toBe("q_power");
  expect(comments[1]!.answers).toEqual({ q_power: "electric" });
  const feedback = (await getOpenFeedback(db, workspace.id, form.id))!;
  expect(feedback[0]!.item?.id).toBe("q_power");

  const status = (await getDraftStatus(db, form.id))!;
  expect(status.tests.results.map((r) => r.passed)).toEqual([true, true]);
});
