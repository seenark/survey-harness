import { beforeEach, describe, expect, test } from "bun:test";

import { subscribe } from "./events";
import { baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { createSignedInUser, resetDb } from "./test-support";
import { auth } from "./services";

beforeEach(() => resetDb(db));

async function setup() {
  const s = await setupForm([
    {
      id: "q_pick",
      type: "single_choice",
      title: "Pick",
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
    },
  ]);
  const patch = (body: unknown, cookie: string | null = s.cookie, formId = s.form.id) =>
    s.req(
      `/api/forms/${formId}/draft/text`,
      {
        method: "PATCH",
        headers: { origin: baseUrl, "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      cookie,
    );
  const revisions = () =>
    db.revision.findMany({ where: { formId: s.form.id }, orderBy: { number: "asc" } });
  const draft = async () =>
    (await db.draft.findUniqueOrThrow({ where: { formId: s.form.id } })).document as any;
  return { ...s, patch, revisions, draft };
}

describe("PATCH /api/forms/:id/draft/text", () => {
  test("several text edits make one admin Revision and one live event", async () => {
    const s = await setup();
    const before = (await s.revisions()).length;
    const events: string[] = [];
    const off = subscribe(s.form.id, (e) => events.push(e.type));
    const res = await s.patch({
      edits: [
        { id: "q_pick", field: "title", from: "Pick", value: "Choose **one**" },
        { id: "q_pick", field: "description", from: "", value: "Hint" },
        { id: "form", field: "welcome.title", from: "Survey", value: "Hello" },
      ],
    });
    off();
    expect(res.status).toBe(200);
    const after = await s.revisions();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)!.authorKind).toBe("admin");
    expect(events).toContain("draft_changed");
    const doc = await s.draft();
    expect(doc.sections[0].items[0]).toMatchObject({
      title: "Choose **one**",
      description: "Hint",
    });
    expect(doc.welcome.title).toBe("Hello");
  });

  test("an empty description removes the field", async () => {
    const s = await setup();
    await s.patch({
      edits: [{ id: "q_pick", field: "description", from: "", value: "Hint" }],
    });
    const res = await s.patch({
      edits: [{ id: "q_pick", field: "description", from: "Hint", value: "" }],
    });
    expect(res.status).toBe(200);
    expect((await s.draft()).sections[0].items[0].description).toBeUndefined();
  });

  test("an option label edit keeps the value and the other options", async () => {
    const s = await setup();
    const res = await s.patch({
      edits: [{ id: "q_pick", field: "option", optionValue: "b", from: "B", value: "Bee" }],
    });
    expect(res.status).toBe(200);
    expect((await s.draft()).sections[0].items[0].options).toEqual([
      { value: "a", label: "A" },
      { value: "b", label: "Bee" },
    ]);
  });

  test("two option edits on one question in one PATCH both apply", async () => {
    const s = await setup();
    const res = await s.patch({
      edits: [
        { id: "q_pick", field: "option", optionValue: "a", from: "A", value: "Ay" },
        { id: "q_pick", field: "option", optionValue: "b", from: "B", value: "Bee" },
      ],
    });
    expect(res.status).toBe(200);
    expect((await s.draft()).sections[0].items[0].options).toEqual([
      { value: "a", label: "Ay" },
      { value: "b", label: "Bee" },
    ]);
  });

  test("a non-text field is refused with a code and nothing is written", async () => {
    const s = await setup();
    const before = (await s.revisions()).length;
    const res = await s.patch({
      edits: [
        { id: "q_pick", field: "title", from: "Pick", value: "ok" },
        { id: "q_pick", field: "show_if", from: "", value: "true" },
      ],
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).code).toBe("text_field_refused");
    expect(await s.revisions()).toHaveLength(before);
  });

  test("another workspace's Form is refused", async () => {
    const s = await setup();
    const other = await createSignedInUser(auth, { name: "Eve", email: "eve@example.com" });
    const res = await s.patch(
      { edits: [{ id: "q_pick", field: "title", from: "Pick", value: "pwned" }] },
      other.cookie,
    );
    expect(res.status).toBe(404);
    expect((await s.draft()).sections[0].items[0].title).toBe("Pick");
  });
});
