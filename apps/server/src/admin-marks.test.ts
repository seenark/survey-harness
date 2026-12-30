import { beforeEach, describe, expect, test } from "bun:test";

import { applyDraftOperations } from "./domain/forms";
import { revertToRevision } from "./domain/revisions";
import { mcpClient } from "./mcp/test-client";
import { app, baseUrl, setupForm } from "./public-test-support";
import { db } from "./services";
import { issueMcpAccessToken, resetDb } from "./test-support";

beforeEach(() => resetDb(db));

async function setup() {
  const s = await setupForm([{ id: "q_name", type: "text", title: "Name" }]);
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie: s.cookie,
    clientName: "AI",
    baseUrl,
  });
  const client = mcpClient(app, baseUrl, accessToken);
  const getForm = async () => (await client.call("get_form", { formId: s.form.id })).data;
  const aiEdit = (op: Record<string, unknown>) =>
    client.call("edit_form", { formId: s.form.id, ops: [op] });
  const target = { workspaceId: s.workspace.id, formId: s.form.id };
  const admin = { kind: "admin", label: "Ada" } as const;
  return { ...s, getForm, aiEdit, target, admin };
}

describe("get_form marks what the admin changed", () => {
  test("the Form title, welcome and ending", async () => {
    const s = await setup();
    await s.aiEdit({ type: "set_form", title: "By AI" });
    const r = await applyDraftOperations(db, {
      ...s.target,
      ops: [
        { type: "set_form", title: "By admin" },
        { type: "set_form", welcome: { title: "Hi" } },
        { type: "set_form", ending: { title: "Bye" } },
      ],
      actor: s.admin,
    });
    expect(r.ok).toBe(true);
    expect((await s.getForm()).admin).toEqual(["title", "welcome", "ending"]);
  });

  test("what an admin revert restored and removed", async () => {
    const s = await setup();
    // Revision 1 adds q_name; the AI then retitles it, retitles the Form and adds q_more.
    await s.aiEdit({ type: "update_item", id: "q_name", patch: { title: "Full name" } });
    await s.aiEdit({ type: "set_form", title: "Renamed" });
    await s.aiEdit({
      type: "add_item",
      parentId: "s_main",
      item: { id: "q_more", type: "text", title: "More" },
    });
    const r = await revertToRevision(db, { ...s.target, number: 1, actor: s.admin });
    expect(r.ok).toBe(true);
    const form = await s.getForm();
    expect(form.admin).toEqual(["title"]);
    expect(form.sections[0].items[0].admin).toBe(true);
    expect(form.sections[0].admin).toBeUndefined();
    expect(form.adminRemoved).toEqual(["q_more"]);
  });
});
