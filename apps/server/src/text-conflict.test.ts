import { beforeEach, describe, expect, test } from "bun:test";

import { applyDraftOperations } from "./domain/forms";
import { baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

async function setup() {
  const s = await setupForm([
    {
      id: "q_pick",
      type: "single_choice",
      title: "Pick",
      options: [{ value: "a", label: "A" }],
    },
  ]);
  const ai = async (op: Record<string, unknown>) => {
    const r = await applyDraftOperations(db, {
      workspaceId: s.workspace.id,
      formId: s.form.id,
      ops: [op as never],
      actor: { kind: "ai", clientId: "ai", label: "AI" },
    });
    expect(r.ok).toBe(true);
  };
  const patch = (edit: Record<string, unknown>) =>
    s.req(
      `/api/forms/${s.form.id}/draft/text`,
      {
        method: "PATCH",
        headers: { origin: baseUrl, "content-type": "application/json" },
        body: JSON.stringify({ edits: [edit] }),
      },
      s.cookie,
    );
  const revisions = () => db.revision.count({ where: { formId: s.form.id } });
  const draft = async () =>
    (await db.draft.findUniqueOrThrow({ where: { formId: s.form.id } })).document as any;
  return { ai, patch, revisions, draft };
}

describe("a text edit against a Draft that changed meanwhile", () => {
  test("answers 409 with the current text and writes nothing", async () => {
    const s = await setup();
    await s.ai({ type: "update_item", id: "q_pick", patch: { title: "AI title" } });
    const before = await s.revisions();
    const res = await s.patch({ id: "q_pick", field: "title", from: "Pick", value: "Mine" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "text_conflict", current: "AI title" });
    expect(await s.revisions()).toBe(before);
    expect((await s.draft()).sections[0].items[0].title).toBe("AI title");
  });

  test("succeeds without a Revision when the text already is the new value", async () => {
    const s = await setup();
    await s.ai({ type: "update_item", id: "q_pick", patch: { title: "Same" } });
    const before = await s.revisions();
    const res = await s.patch({ id: "q_pick", field: "title", from: "Pick", value: "Same" });
    expect(res.status).toBe(200);
    expect(await s.revisions()).toBe(before);
  });

  test("renaming an option keeps an option added meanwhile", async () => {
    const s = await setup();
    await s.ai({
      type: "update_item",
      id: "q_pick",
      patch: {
        options: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ],
      },
    });
    const res = await s.patch({
      id: "q_pick",
      field: "option",
      optionValue: "a",
      from: "A",
      value: "Ay",
    });
    expect(res.status).toBe(200);
    expect((await s.draft()).sections[0].items[0].options).toEqual([
      { value: "a", label: "Ay" },
      { value: "b", label: "B" },
    ]);
  });

  test("a card edit keeps the other text of the card", async () => {
    const s = await setup();
    await s.ai({ type: "set_form", welcome: { title: "Hello", body: "AI body" } });
    const res = await s.patch({ id: "form", field: "welcome.title", from: "Hello", value: "Hi" });
    expect(res.status).toBe(200);
    expect((await s.draft()).welcome).toEqual({ title: "Hi", body: "AI body" });
  });

  test("a deleted target is named by code", async () => {
    const s = await setup();
    const res = await s.patch({ id: "q_gone", field: "title", from: "Old", value: "New" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "text_target_unknown" });
  });
});
