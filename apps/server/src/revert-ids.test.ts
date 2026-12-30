import { beforeEach, expect, test } from "bun:test";
import type { Form, Operation } from "@coforms/engine";

import { createComment, listComments } from "./domain/comments";
import { applyDraftOperations } from "./domain/forms";
import { revertToRevision } from "./domain/revisions";
import { baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const name = { id: "q_name", type: "text", title: "Name" };

/** `setupForm` plus edits and reverts; every call returns the Revision it made. */
async function history(questions: Record<string, unknown>[]) {
  const s = await setupForm(questions);
  const target = { workspaceId: s.workspace.id, formId: s.form.id };
  const actor = { kind: "admin", label: "test" } as const;
  const edit = async (...ops: Operation[]) => {
    const r = await applyDraftOperations(db, { ...target, actor, ops });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.revision;
  };
  const revert = async (number: number) => {
    const r = await revertToRevision(db, { ...target, actor, number });
    if (!r.ok) throw new Error(r.kind);
    const draft = await db.draft.findUniqueOrThrow({ where: { formId: s.form.id } });
    const revision = await db.revision.findFirstOrThrow({
      where: { formId: s.form.id, number: r.revision },
    });
    expect(revision.document).toEqual(draft.document);
    return r;
  };
  return { ...s, target, edit, revert };
}

const items = (form: Form) => form.sections[0]!.items as any[];
const ids = (form: Form) => items(form).map((i) => i.id);
const values = (item: any) => item.options.map((o: any) => o.value);
const rename = (from: string, to: string, questionId?: string): Operation => ({
  type: "rename_id",
  from,
  to,
  questionId,
});

test("a revert past a rename of a published question keeps one column", async () => {
  const s = await history([name, { id: "q_old", type: "text", title: "Fuel" }]);
  await s.edit(rename("q_old", "q_fuel"));
  await s.publishForm();
  const partial = await s.startPartial();
  expect((await s.save(partial.token, { q_fuel: "ev" })).status).toBe(200);
  expect((await s.submit(partial.token)).status).toBe(201);

  const res = await s.req(
    `/api/forms/${s.form.id}/revisions/2/revert`,
    { method: "POST", headers: { origin: baseUrl } },
    s.cookie,
  );
  expect(res.status).toBe(200);
  await s.publishForm();

  const table = (await (
    await s.req(`/api/forms/${s.form.id}/responses`, undefined, s.cookie)
  ).json()) as { columns: { label: string }[] };
  expect(table.columns.filter((c) => c.label === "Fuel")).toHaveLength(1);
});

test("chains of renames reach Conditions and Validation rules; unpublished ones are not applied", async () => {
  const s = await history([
    name,
    {
      id: "q_a",
      type: "single_choice",
      title: "Fuel",
      options: [
        { value: "v1", label: "EV" },
        { value: "petrol", label: "Petrol" },
      ],
    },
    { id: "q_n", type: "number", title: "Count", show_if: "q_a == 'v1'" },
    { id: "q_draft", type: "text", title: "Draft only" },
  ]);
  const before = await s.edit({
    type: "set_validations",
    questionId: "q_n",
    validations: [{ rule: "q_a != 'v1' || q_n > 0", message: "positive" }],
  });
  await s.edit(rename("q_a", "q_b"), rename("v1", "v2", "q_b"));
  await s.edit(rename("q_b", "q_fuel"), rename("v2", "ev", "q_fuel"));
  await db.testCase.create({
    data: {
      formId: s.form.id,
      name: "electric",
      answers: { q_fuel: "ev" },
      expect: { visible: ["q_n"] },
    },
  });
  await s.publishForm();
  await s.edit({ type: "delete_item", id: "q_draft" });
  await s.edit({
    type: "add_item",
    parentId: "s_main",
    item: { id: "q_extra", type: "text", title: "X" },
  });
  await s.edit(rename("q_extra", "q_extra_2"));

  const { document } = await s.revert(before);
  expect(ids(document)).toEqual(["q_name", "q_fuel", "q_n", "q_draft"]);
  expect(values(items(document)[1])).toEqual(["ev", "petrol"]);
  expect(items(document)[2].show_if).toBe("q_fuel == 'ev'");
  expect(items(document)[2].validations[0].rule).toBe("q_fuel != 'ev' || q_n > 0");
});

test("swapped published ids are swapped back onto the same questions", async () => {
  const s = await history([
    { id: "q_x", type: "text", title: "First" },
    { id: "q_y", type: "text", title: "Second" },
  ]);
  await s.edit(rename("q_x", "q_t"), rename("q_y", "q_x"), rename("q_t", "q_y"));
  await s.publishForm();

  const { document } = await s.revert(2);
  expect(items(document).map((i) => [i.title, i.id])).toEqual([
    ["First", "q_y"],
    ["Second", "q_x"],
  ]);
});

test("a swap is reverted when the usual temporary names are taken", async () => {
  const option = (value: string) => ({ value, label: value });
  const s = await history([
    {
      id: "q_x",
      type: "single_choice",
      title: "First",
      options: [option("a"), option("b"), option("a__swap")],
    },
    { id: "q_y", type: "text", title: "Second" },
    { id: "q_x__swap", type: "text", title: "Third" },
  ]);
  await s.edit(rename("a", "t", "q_x"), rename("b", "a", "q_x"), rename("t", "b", "q_x"));
  await s.edit(rename("q_x", "q_t"), rename("q_y", "q_x"), rename("q_t", "q_y"));
  await s.publishForm();

  const { document } = await s.revert(3);
  expect(ids(document)).toEqual(["q_y", "q_x", "q_x__swap"]);
  expect(values(items(document)[0])).toEqual(["b", "a", "a__swap"]);
});

test("an id reused for another question does not take over the first one's rename", async () => {
  const s = await history([name, { id: "q_a", type: "text", title: "First" }]);
  await s.edit({ type: "delete_item", id: "q_a" });
  await s.edit({
    type: "add_item",
    parentId: "s_main",
    item: { id: "q_a", type: "text", title: "Other" },
  });
  await s.edit(rename("q_a", "q_z"));
  await s.publishForm();

  expect(ids((await s.revert(2)).document)).toEqual(["q_name", "q_a"]);
});

test("a published id survives later deletion and reverts made in between", async () => {
  const s = await history([name, { id: "q_a", type: "text", title: "Fuel" }]);
  await s.edit(rename("q_a", "q_b"));
  await s.revert(2);
  await s.edit(rename("q_a", "q_c"));
  await s.publishForm();
  await s.edit({ type: "delete_item", id: "q_c" });

  const first = await s.revert(2);
  expect(ids(first.document)).toEqual(["q_name", "q_c"]);
  // Reverting to a Revision the revert itself made, and past it again.
  expect(ids((await s.revert(first.revision)).document)).toEqual(["q_name", "q_c"]);
  expect(ids((await s.revert(3)).document)).toEqual(["q_name", "q_c"]);
});

test("comments go back with a revert to an id that was never published", async () => {
  const s = await history([name, { id: "q_a", type: "text", title: "Fuel" }]);
  await createComment(db, { ...s.target, kind: "comment", body: "?", questionId: "q_a" });
  const renamed = await s.edit(rename("q_a", "q_b"));

  const comment = async () => (await listComments(db, s.workspace.id, s.form.id))![0]!.questionId;
  expect(ids((await s.revert(2)).document)).toEqual(["q_name", "q_a"]);
  expect(await comment()).toBe("q_a");
  await s.revert(renamed);
  expect(await comment()).toBe("q_b");
});
