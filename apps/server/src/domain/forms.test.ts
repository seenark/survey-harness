import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@survey-harness/db/workspace";

import { subscribe, type FormEvent } from "../events";
import { auth, db } from "../services";
import { createSignedInUser, resetDb } from "../test-support";
import { applyDraftOperation, createForm } from "./forms";

beforeEach(() => resetDb(db));

async function setup() {
  const { user } = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
  const workspace = await getOrCreateWorkspace(db, user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "S" });
  return { workspace, form };
}

const op = (id: string) =>
  ({
    type: "add_question",
    parentId: "s_main",
    question: { id, type: "text", title: id },
  }) as const;
const actor = { kind: "admin", label: "Ada" } as const;

describe("applyDraftOperation", () => {
  test("publishes draft_changed to subscribers once the change is saved", async () => {
    const { workspace, form } = await setup();
    const events: FormEvent[] = [];
    const unsubscribe = subscribe(form.id, (e) => events.push(e));
    await applyDraftOperation(db, {
      workspaceId: workspace.id,
      formId: form.id,
      op: op("q_a"),
      actor,
    });
    unsubscribe();
    await applyDraftOperation(db, {
      workspaceId: workspace.id,
      formId: form.id,
      op: op("q_b"),
      actor,
    });
    expect(events.filter((e) => e.type === "draft_changed")).toEqual([
      { type: "draft_changed", revision: 1 },
    ]);
  });

  test("a rejected operation saves and publishes nothing", async () => {
    const { workspace, form } = await setup();
    const events: FormEvent[] = [];
    subscribe(form.id, (e) => events.push(e));
    const result = await applyDraftOperation(db, {
      workspaceId: workspace.id,
      formId: form.id,
      op: { ...op("q_a"), parentId: "s_missing" },
      actor,
    });
    expect(result.ok).toBe(false);
    expect(events).toEqual([]);
    expect(await db.revision.count({ where: { formId: form.id } })).toBe(0);
  });

  test("concurrent edits get distinct consecutive Revision numbers", async () => {
    const { workspace, form } = await setup();
    await Promise.all(
      ["q_a", "q_b", "q_c"].map((id) =>
        applyDraftOperation(db, { workspaceId: workspace.id, formId: form.id, op: op(id), actor }),
      ),
    );
    const numbers = (await db.revision.findMany({ where: { formId: form.id } })).map(
      (r) => r.number,
    );
    expect(numbers.sort()).toEqual([1, 2, 3]);
  });
});
