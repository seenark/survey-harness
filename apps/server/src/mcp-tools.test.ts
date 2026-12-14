import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { createApp } from "./app";
import { imageFetchOptions } from "./domain/branding";
import { ENV } from "./env.server";
import { mcpClient } from "./mcp/test-client";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(async () => {
  imageFetchOptions.allowPrivateNetwork = true;
  await resetDb(db);
});

async function user(name: string, email: string, clientName = `${name}'s AI`) {
  const signedIn = await createSignedInUser(auth, { name, email });
  const { accessToken, clientId } = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName,
    baseUrl,
  });
  const client = mcpClient(app, baseUrl, accessToken);
  const { data } = await client.call("create_form", { title: `${name}'s form` });
  return { ...signedIn, client, clientId, clientName, formId: data.formId as string };
}

const question = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "text",
  title: id,
  ...extra,
});
const addItem = (item: Record<string, unknown>, parentId = "s_main") => ({
  type: "add_item",
  parentId,
  item,
});

const PNG = (() => {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, 8);
  new DataView(bytes.buffer).setUint32(20, 6);
  return bytes;
})();
const images = Bun.serve({
  port: 0,
  fetch: (req) =>
    new URL(req.url).pathname === "/logo.png"
      ? new Response(PNG, { headers: { "content-type": "image/png" } })
      : new Response("nope", { status: 404 }),
});
afterAll(() => images.stop(true));

describe("create_form, list_forms, get_form", () => {
  test("create_form returns the design page URL; list_forms pages and filters within the workspace", async () => {
    const ada = await user("Ada", "ada@example.com");
    expect(ada.formId).toBeString();
    const created = await ada.client.call("create_form", { title: "Second" });
    expect(created.data.url).toBe(`${baseUrl}/forms/${created.data.formId}/design`);
    await ada.client.call("create_form", { title: "Third" });

    const first = (await ada.client.call("list_forms", { limit: 2 })).data;
    expect(first.forms).toHaveLength(2);
    expect(first.nextCursor).toBeString();
    const rest = (await ada.client.call("list_forms", { limit: 2, cursor: first.nextCursor })).data;
    expect(rest.forms).toHaveLength(1);
    expect(rest.nextCursor).toBeUndefined();
    const found = (await ada.client.call("list_forms", { query: "second" })).data.forms;
    expect(found.map((f: any) => f.title)).toEqual(["Second"]);
    expect(found[0]).toMatchObject({ live: null, draftChanged: true, responses: 0 });
  });

  test("get_form gives a compact outline, expands ids, and includes tests, theme and images on request", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", {
      formId,
      ops: [
        addItem(question("q_name", { title: "**Name**", required: true })),
        addItem(
          question("q_age", {
            show_if: "has(q_name)",
            validations: [{ rule: "len(q_age) > 1", message: "Too short" }],
          }),
        ),
      ],
    });
    await client.call("manage_tests", {
      formId,
      upsert: [{ name: "t1", answers: {}, expect: { hidden: ["q_age"] } }],
      run: false,
    });
    const out = (await client.call("get_form", { formId, include: ["tests", "theme", "images"] }))
      .data;
    const [name, age] = out.sections[0].items;
    expect(name).toMatchObject({ id: "q_name", type: "text", title: "Name", required: true });
    expect(age).toMatchObject({ id: "q_age", show_if: "has(q_name)" });
    expect(out.tests.map((t: any) => t.name)).toEqual(["t1"]);
    expect(out.images).toEqual([]);
    expect("theme" in out).toBe(true);

    const full = (await client.call("get_form", { formId, ids: ["q_age", "nope"] })).data;
    expect(full.items.q_age.show_if).toBe("has(q_name)");
    expect(full.missing).toEqual(["nope"]);
  });

  test("get_form marks items the admin changed after the AI's last Revision", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", {
      formId,
      ops: [addItem(question("q_a")), addItem(question("q_b"))],
    });
    await db.revision.create({
      data: {
        formId,
        number: 2,
        document: (await db.draft.findUniqueOrThrow({ where: { formId } })).document as object,
        authorKind: "admin",
        authorLabel: "Ada",
        operations: [{ type: "update_item", ids: ["q_b"] }],
      },
    });
    const items = (await client.call("get_form", { formId })).data.sections[0].items;
    expect(items.map((i: any) => i.admin)).toEqual([undefined, true]);
  });

  test("another AI client's later Revision does not hide an admin edit from this client", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", { formId, ops: [addItem(question("q_a"))] });
    const document = (await db.draft.findUniqueOrThrow({ where: { formId } })).document as object;
    await db.revision.create({
      data: {
        formId,
        number: 2,
        document,
        authorKind: "admin",
        authorLabel: "Ada",
        operations: [{ type: "update_item", ids: ["q_a"] }],
      },
    });
    await db.revision.create({
      data: {
        formId,
        number: 3,
        document,
        authorKind: "ai",
        authorLabel: "Other AI",
        authorClientId: "https://other.example.com/client.json",
        operations: [{ type: "update_item", ids: ["q_other"] }],
      },
    });
    const items = (await client.call("get_form", { formId })).data.sections[0].items;
    expect(items.map((i: any) => i.admin)).toEqual([true]);
  });

  test("unknown formId is not_found on every Form tool", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const formId = "nope";
    const calls: [string, Record<string, unknown>][] = [
      ["get_form", { formId }],
      ["edit_form", { formId, ops: [{ type: "set_form", title: "x" }] }],
      ["add_image", { formId }],
      ["add_image", { formId, url: "http://localhost/x.png" }],
      ["simulate", { formId, answers: {} }],
      ["manage_tests", { formId }],
      ["check_form", { formId }],
      ["feedback", { formId }],
      ["revert", { formId, revision: 1 }],
      ["request_publish", { formId }],
    ];
    for (const [name, args] of calls) {
      const r = await client.call(name, args);
      expect(r.isError, name).toBe(true);
      expect(r.data.error, name).toBe("not_found");
    }
  });

  test("another workspace's Form looks exactly like a missing one, for reads and writes", async () => {
    const ada = await user("Ada", "ada@example.com");
    const bob = await user("Bob", "bob@example.com");
    const { formId } = ada;
    const calls: [string, Record<string, unknown>][] = [
      ["get_form", { formId }],
      ["edit_form", { formId, ops: [addItem(question("q_x"))] }],
      ["simulate", { formId, answers: {} }],
      ["manage_tests", { formId, upsert: [{ name: "t", answers: {}, expect: {} }] }],
      ["check_form", { formId }],
      ["feedback", { formId }],
      ["revert", { formId, revision: 1 }],
      ["request_publish", { formId }],
      ["add_image", { formId }],
    ];
    for (const [name, args] of calls) {
      const r = await bob.client.call(name, args);
      expect(r.data.error, name).toBe("not_found");
    }
    expect(await db.revision.count({ where: { formId } })).toBe(0);
    expect(await db.pendingPublish.count()).toBe(0);
    const list = (await bob.client.call("list_forms")).data.forms;
    expect(list.map((f: any) => f.formId)).toEqual([bob.formId]);
  });
});

describe("edit_form", () => {
  test("a batch is one Revision authored by the AI client, with changed ids and Issue delta", async () => {
    const { client, formId, clientId } = await user("Ada", "ada@example.com", "Claude");
    const r = await client.call("edit_form", {
      formId,
      ops: [
        addItem(question("q_rating", { type: "number" })),
        addItem(question("q_why", { show_if: "q_missing == 1" })),
        { type: "set_form", title: "Renamed" },
      ],
    });
    expect(r.isError).toBe(false);
    expect(r.data.revision).toBe(1);
    expect(r.data.changed).toEqual(["q_rating", "q_why", "form"]);
    expect(r.data.new.map((i: any) => i.code)).toContain("condition_unknown_question");
    expect(r.data.ready.errors).toBeGreaterThan(0);

    const revisions = await db.revision.findMany({ where: { formId } });
    expect(revisions).toHaveLength(1);
    expect(revisions[0]).toMatchObject({
      authorKind: "ai",
      authorLabel: "Claude",
      authorClientId: clientId,
    });

    const fix = await client.call("edit_form", {
      formId,
      ops: [{ type: "set_condition", id: "q_why", field: "show_if", condition: "q_rating <= 5" }],
    });
    expect(fix.data.gone.map((i: any) => i.code)).toContain("condition_unknown_question");
    expect(fix.data.ready.errors).toBe(0);
    expect(await db.revision.count({ where: { formId } })).toBe(2);
  });

  test("a failing op reports its index and a Skill, and nothing is applied", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const engineFail = await client.call("edit_form", {
      formId,
      ops: [addItem(question("q_ok")), addItem(question("q_bad"), "s_nope")],
    });
    expect(engineFail.isError).toBe(true);
    expect(engineFail.data.index).toBe(1);
    expect(engineFail.data.fix).toContain("reference/items");

    const shapeFail = await client.call("edit_form", {
      formId,
      ops: [
        addItem(question("q_ok")),
        { type: "set_condition", id: "q_ok", field: "bogus", condition: "x" },
      ],
    });
    expect(shapeFail.isError).toBe(true);
    expect(shapeFail.data.index).toBe(1);
    expect(shapeFail.data.fix).toContain("reference/conditions");

    expect(await db.revision.count({ where: { formId } })).toBe(0);
    expect((await client.call("get_form", { formId })).data.sections[0].items).toEqual([]);
  });
});

describe("add_image", () => {
  test("with a url the image lands in the library; without one an upload link comes back", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const added = await client.call("add_image", {
      formId,
      url: `http://127.0.0.1:${images.port}/logo.png`,
      alt: "Logo",
    });
    expect(added.isError).toBe(false);
    const library = (await client.call("get_form", { formId, include: ["images"] })).data.images;
    expect(library.map((i: any) => i.id)).toEqual([added.data.imageId]);
    expect(library[0].alt).toBe("Logo");

    const link = await client.call("add_image", { formId });
    expect(link.data.uploadUrl).toBe(`${baseUrl}/forms/${formId}/settings#images`);

    const bad = await client.call("add_image", {
      formId,
      url: `http://127.0.0.1:${images.port}/missing.png`,
    });
    expect(bad.isError).toBe(true);
  });
});

describe("read_skill", () => {
  test("search returns summaries, handle returns the text, unknown handle is an error", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const found = (await client.call("read_skill", { query: "items" })).data as unknown as {
      handle: string;
    }[];
    expect(Array.isArray(found) ? found.length : 0).toBeGreaterThan(0);
    const body = await client.call("read_skill", { handle: (found as any)[0].handle });
    expect(body.isError).toBe(false);
    expect(JSON.parse(body.text)).toBeString();
    const unknown = await client.call("read_skill", { handle: "nope/nothing" });
    expect(unknown.isError).toBe(true);
  });
});

describe("simulate, manage_tests, check_form", () => {
  async function formWithLogic() {
    const ada = await user("Ada", "ada@example.com");
    await ada.client.call("edit_form", {
      formId: ada.formId,
      ops: [
        addItem(question("q_rating", { type: "number" })),
        addItem(question("q_why", { show_if: "q_rating <= 2" })),
        {
          type: "set_validations",
          questionId: "q_rating",
          validations: [{ rule: "q_rating >= 1", message: "At least 1" }],
        },
      ],
    });
    return ada;
  }

  test("simulate shows visibility, required and failed rules", async () => {
    const { client, formId } = await formWithLogic();
    const low = (await client.call("simulate", { formId, answers: { q_rating: 0 } })).data;
    expect(low.visible).toContain("q_why");
    expect(low.failed.q_rating[0].message).toBe("At least 1");
    const high = (await client.call("simulate", { formId, answers: { q_rating: 5 } })).data;
    expect(high.visible).not.toContain("q_why");
  });

  test("manage_tests upserts, runs, deletes, and reports failures and uncovered Conditions", async () => {
    const { client, formId } = await formWithLogic();
    const r = (
      await client.call("manage_tests", {
        formId,
        upsert: [
          { name: "low shows why", answers: { q_rating: 1 }, expect: { visible: ["q_why"] } },
          { name: "wrong", answers: { q_rating: 5 }, expect: { visible: ["q_why"] } },
        ],
      })
    ).data;
    expect(r.saved).toEqual(["low shows why", "wrong"]);
    expect(r.tests).toMatchObject({ passing: 1, total: 2 });
    expect(r.tests.failed.map((f: any) => f.name)).toEqual(["wrong"]);

    const fixed = (
      await client.call("manage_tests", {
        formId,
        upsert: [{ name: "wrong", answers: { q_rating: 5 }, expect: { hidden: ["q_why"] } }],
        delete: ["ghost"],
      })
    ).data;
    expect(fixed.tests).toMatchObject({ passing: 2, total: 2, uncovered: [] });
    expect(fixed.unknownNames).toEqual(["ghost"]);

    const gone = (await client.call("manage_tests", { formId, delete: ["wrong"], run: false }))
      .data;
    expect(gone.deleted).toEqual(["wrong"]);
    expect(gone.tests).toBeUndefined();

    const invalid = await client.call("manage_tests", {
      formId,
      upsert: [{ name: "x", answers: { q_nope: 1 }, expect: {} }],
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.data.index).toBe(0);
  });

  test("check_form lists blockers, issues by severity and the Test summary", async () => {
    const { client, formId } = await formWithLogic();
    const r = (await client.call("check_form", { formId })).data;
    expect(r.publishable).toBe(false);
    expect(r.blockers.map((b: any) => b.code)).toContain("no_test_cases");
    expect(r.suggestions.map((s: any) => s.code)).toContain("no_cover");
    expect(r.errors).toEqual([]);
    expect(r.tests).toMatchObject({ passing: 0, total: 0 });
  });
});

describe("feedback, revert, request_publish", () => {
  test("feedback lists open comments with item context and resolves them", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", { formId, ops: [addItem(question("q_a"))] });
    const comment = await db.comment.create({
      data: { formId, kind: "comment", body: "Reword this", questionId: "q_a" },
    });
    const open = (await client.call("feedback", { formId })).data.open;
    expect(open).toMatchObject([
      { commentId: comment.id, body: "Reword this", item: { id: "q_a" } },
    ]);

    const done = (
      await client.call("feedback", {
        formId,
        resolve: [
          { commentId: comment.id, resolution: "Reworded" },
          { commentId: "nope", resolution: "x" },
        ],
      })
    ).data;
    expect(done.open).toEqual([]);
    expect(done.resolved).toEqual([comment.id]);
    expect(done.unknownCommentIds).toEqual(["nope"]);
  });

  test("a comment the admin pins on a Group reaches the AI with that Group and shows as openComments", async () => {
    const { client, formId, cookie } = await user("Ada", "ada@example.com");
    await client.call("edit_form", {
      formId,
      ops: [addItem({ type: "group", id: "g_intro", title: "**Intro**", items: [] })],
    });
    const res = await app.handle(
      new Request(`${baseUrl}/api/forms/${formId}/comments`, {
        method: "POST",
        headers: { cookie, origin: baseUrl, "content-type": "application/json" },
        body: JSON.stringify({ body: "Shorter heading", questionId: "g_intro" }),
      }),
    );
    expect(res.status).toBe(200);

    expect((await client.call("check_form", { formId })).data.openComments).toBe(1);
    const edited = await client.call("edit_form", {
      formId,
      ops: [{ type: "update_item", id: "g_intro", patch: { title: "Intro" } }],
    });
    expect(edited.data.ready.openComments).toBe(1);
    expect((await client.call("feedback", { formId })).data.open).toMatchObject([
      { body: "Shorter heading", item: { id: "g_intro", type: "group", title: "Intro" } },
    ]);
  });

  test("revert restores an earlier Revision as a new one; an unknown Revision is an error", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    await client.call("edit_form", { formId, ops: [addItem(question("q_a"))] });
    await client.call("edit_form", { formId, ops: [addItem(question("q_b"))] });
    const r = (await client.call("revert", { formId, revision: 1 })).data;
    expect(r).toMatchObject({ revision: 3, added: [], removed: ["q_b"] });
    const ids = (await client.call("get_form", { formId })).data.sections[0].items.map(
      (i: any) => i.id,
    );
    expect(ids).toEqual(["q_a"]);
    expect((await client.call("revert", { formId, revision: 99 })).isError).toBe(true);
  });

  test("request_publish records a pending publish and never publishes", async () => {
    const { client, formId } = await user("Ada", "ada@example.com");
    const r = (await client.call("request_publish", { formId })).data;
    expect(r.pending).toBe(true);
    expect(r.publishable).toBe(false);
    expect(r.next).toContain(`${baseUrl}/forms/${formId}/design`);
    expect(await db.pendingPublish.count({ where: { formId, status: "pending" } })).toBe(1);
    expect(await db.version.count({ where: { formId } })).toBe(0);
  });
});
