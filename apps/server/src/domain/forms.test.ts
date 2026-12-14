import { beforeEach, describe, expect, test } from "bun:test";
import { getOrCreateWorkspace } from "@coforms/db/workspace";

import { subscribe, type FormEvent } from "../events";
import { auth, db } from "../services";
import { createSignedInUser, resetDb } from "../test-support";
import { applyDraftOperations, createForm } from "./forms";

beforeEach(() => resetDb(db));

async function setup() {
  const { user } = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
  const workspace = await getOrCreateWorkspace(db, user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "S" });
  return { workspace, form };
}

const op = (id: string) =>
  ({
    type: "add_item",
    parentId: "s_main",
    item: { id, type: "text", title: id },
  }) as const;
const actor = { kind: "admin", label: "Ada" } as const;

describe("applyDraftOperations", () => {
  test("publishes draft_changed to subscribers once the change is saved", async () => {
    const { workspace, form } = await setup();
    const events: FormEvent[] = [];
    const unsubscribe = subscribe(form.id, (e) => events.push(e));
    await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [op("q_a")],
      actor,
    });
    unsubscribe();
    await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [op("q_b")],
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
    const result = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [{ ...op("q_a"), parentId: "s_missing" }],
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
        applyDraftOperations(db, {
          workspaceId: workspace.id,
          formId: form.id,
          ops: [op(id)],
          actor,
        }),
      ),
    );
    const numbers = (await db.revision.findMany({ where: { formId: form.id } })).map(
      (r) => r.number,
    );
    expect(numbers.sort()).toEqual([1, 2, 3]);
  });

  test("a batch is one Revision, one activity entry and one live event", async () => {
    const { workspace, form } = await setup();
    const events: FormEvent[] = [];
    subscribe(form.id, (e) => events.push(e));
    const result = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [op("q_a"), op("q_b"), { type: "set_form", language: "en" }],
      actor,
    });
    expect(result.ok && result.revision).toBe(1);
    const revisions = await db.revision.findMany({ where: { formId: form.id } });
    expect(revisions).toHaveLength(1);
    expect(revisions[0]!.operations).toMatchObject([
      { type: "add_item", ids: ["q_a"] },
      { type: "add_item", ids: ["q_b"] },
      { type: "set_form", ids: [] },
    ]);
    const activity = await db.activityEntry.findMany({ where: { formId: form.id } });
    expect(activity.filter((a) => a.kind === "operations_applied")).toHaveLength(1);
    expect(events.filter((e) => e.type === "draft_changed")).toHaveLength(1);
  });

  test("a failing operation in a batch applies nothing and reports its index", async () => {
    const { workspace, form } = await setup();
    const result = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [op("q_a"), op("q_a")],
      actor,
    });
    expect(!result.ok && result.kind === "operation" && result.index).toBe(1);
    expect(await db.revision.count({ where: { formId: form.id } })).toBe(0);
    const stored = await db.draft.findUniqueOrThrow({ where: { formId: form.id } });
    expect(JSON.stringify(stored.document)).not.toContain("q_a");
  });
});
