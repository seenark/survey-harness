import { beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getOrCreateWorkspace } from "@coforms/db/workspace";

import { createApp } from "./app";
import { applyDraftOperations, createForm } from "./domain/forms";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

const admin = { kind: "admin", label: "test" } as const;

async function setup(email = "a@example.com") {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email });
  const workspace = await getOrCreateWorkspace(db, signedIn.user.id);
  const form = await createForm(db, { workspaceId: workspace.id, title: "Car survey" });
  const add = async (parentId: string, question: Record<string, unknown>) => {
    const r = await applyDraftOperations(db, {
      workspaceId: workspace.id,
      formId: form.id,
      ops: [{ type: "add_item", parentId, item: question } as never],
      actor: admin,
    });
    expect(r.ok).toBe(true);
  };
  await add("s_main", { id: "q_name", type: "text", title: "Name", required: true });
  await add("s_main", {
    id: "q_has_car",
    type: "single_choice",
    title: "Own a car?",
    required: true,
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
    ],
  });
  await add("s_main", {
    id: "q_car",
    type: "text",
    title: "Which car?",
    show_if: "q_has_car == 'yes'",
  });
  const call = (path: string, init: RequestInit = {}, cookie: string | null = signedIn.cookie) =>
    app.handle(
      new Request(`${baseUrl}${path}`, {
        ...init,
        headers: {
          origin: baseUrl,
          ...(cookie ? { cookie } : {}),
          ...(init.headers as object),
        },
      }),
    );
  const addTests = () =>
    db.testCase.createMany({
      data: [
        {
          formId: form.id,
          name: "owner",
          answers: { q_has_car: "yes" },
          expect: { visible: ["q_car"] },
        },
        {
          formId: form.id,
          name: "non owner",
          answers: { q_has_car: "no" },
          expect: { hidden: ["q_car"] },
        },
      ],
    });
  const publishForm = () => call(`/api/forms/${form.id}/publish`, { method: "POST" });
  return { ...signedIn, workspace, form, add, call, addTests, publishForm };
}

describe("publish", () => {
  test("MCP publish creates a pending request, never a Version", async () => {
    const s = await setup();
    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: s.cookie,
      clientName: "Ada's AI",
      baseUrl,
    });
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        fetch: (input, init) =>
          Promise.resolve(app.handle(new Request(input instanceof URL ? input.href : input, init))),
        requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
      }),
    );
    const call = async () =>
      (
        (await client.callTool({ name: "publish", arguments: { formId: s.form.id } })) as {
          content: { text: string }[];
        }
      ).content[0]!.text;
    const first = await call();
    expect(first).toContain("NOT published");
    expect(first).toContain(`/forms/${s.form.id}/preview`);
    expect(first).toContain("no test cases");
    await call();

    expect(await db.version.count({ where: { formId: s.form.id } })).toBe(0);
    expect(await db.pendingPublish.count({ where: { formId: s.form.id, status: "pending" } })).toBe(
      1,
    );
    const res = await s.call(`/api/forms/${s.form.id}/publication`);
    const pub = (await res.json()) as any;
    expect(pub.pending.requestedByLabel).toBe("Ada's AI");
    expect(pub.liveVersion).toBeNull();
  });

  test("admin publish is blocked with blockers until tests cover the Draft", async () => {
    const s = await setup();
    const blocked = await s.publishForm();
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as any).blockers).toContainEqual({
      code: "no_test_cases",
      params: { count: 0 },
      message: "no test cases",
    });

    // Only one side of the Condition covered, plus a failing test.
    await db.testCase.create({
      data: {
        formId: s.form.id,
        name: "one",
        answers: { q_has_car: "yes" },
        expect: { visible: ["q_car"] },
      },
    });
    let body = (await (await s.publishForm()).json()) as any;
    const uncovered = body.blockers.find((b: any) => b.code === "uncovered_conditions");
    expect(uncovered.params.questionIds).toEqual(["q_car"]);
    await db.testCase.create({
      data: {
        formId: s.form.id,
        name: "bad",
        answers: { q_has_car: "no" },
        expect: { visible: ["q_car"] },
      },
    });
    body = (await (await s.publishForm()).json()) as any;
    expect(body.blockers.find((b: any) => b.code === "failing_tests").params.count).toBe(1);
    expect(await db.version.count({ where: { formId: s.form.id } })).toBe(0);
  });

  test("auth: 401 signed out, 404 across workspaces", async () => {
    const s = await setup();
    expect((await s.call(`/api/forms/${s.form.id}/publication`, {}, null)).status).toBe(401);
    expect((await s.call(`/api/forms/${s.form.id}/publish`, { method: "POST" }, null)).status).toBe(
      401,
    );
    const other = await createSignedInUser(auth, { name: "Bob", email: "b@example.com" });
    expect((await s.call(`/api/forms/${s.form.id}/publication`, {}, other.cookie)).status).toBe(
      404,
    );
    expect(
      (await s.call(`/api/forms/${s.form.id}/publish`, { method: "POST" }, other.cookie)).status,
    ).toBe(404);
  });

  test("publish creates v1, confirms pending, deletes TestResponses, double publish is one Version", async () => {
    const s = await setup();
    await s.addTests();
    await db.pendingPublish.create({ data: { formId: s.form.id, requestedByLabel: "AI" } });
    await db.testResponse.create({ data: { formId: s.form.id, answers: { q_name: "x" } } });

    const [r1, r2] = await Promise.all([s.publishForm(), s.publishForm()]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(((await r1.json()) as any).version).toBe(1);
    expect(((await r2.json()) as any).version).toBe(1);
    expect(await db.version.count({ where: { formId: s.form.id } })).toBe(1);
    expect(await db.testResponse.count({ where: { formId: s.form.id } })).toBe(0);
    expect(
      await db.pendingPublish.count({ where: { formId: s.form.id, status: "confirmed" } }),
    ).toBe(1);
    expect(
      await db.activityEntry.count({
        where: { formId: s.form.id, kind: "published", params: { equals: { version: 1 } } },
      }),
    ).toBe(1);

    const pub = (await (await s.call(`/api/forms/${s.form.id}/publication`)).json()) as any;
    expect(pub.liveVersion).toBe(1);
    expect(pub.pending).toBeNull();
    expect(pub.publicUrl).toBe(`${baseUrl}/f/${s.form.slug}`);
  });

  test("publication.draftDiffers is true until published, false after, true after a new Revision", async () => {
    const s = await setup();
    await s.addTests();
    const get = async () =>
      (
        (await (await s.call(`/api/forms/${s.form.id}/publication`)).json()) as {
          draftDiffers: boolean;
        }
      ).draftDiffers;
    expect(await get()).toBe(true);
    expect((await s.publishForm()).status).toBe(200);
    expect(await get()).toBe(false);
    await s.add("s_main", { id: "q_extra", type: "text", title: "Extra" });
    expect(await get()).toBe(true);
  });

  test("cancel marks the pending request cancelled", async () => {
    const s = await setup();
    await db.pendingPublish.create({ data: { formId: s.form.id, requestedByLabel: "AI" } });
    const res = await s.call(`/api/forms/${s.form.id}/publish/cancel`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(
      await db.pendingPublish.count({ where: { formId: s.form.id, status: "cancelled" } }),
    ).toBe(1);
  });
});
