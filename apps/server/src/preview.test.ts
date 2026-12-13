import { beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

type Tool = { content: { type: string; text?: string }[]; isError?: boolean };
const payload = (result: unknown) =>
  JSON.parse((result as Tool).content[0]!.text!) as Record<string, any>;

async function user(name: string, email: string) {
  const signedIn = await createSignedInUser(auth, { name, email });
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName: `${name}'s AI`,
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
  const created = payload(
    await client.callTool({ name: "create_form", arguments: { title: `${name}'s form` } }),
  );
  return { ...signedIn, client, formId: created.formId as string };
}

type Admin = Awaited<ReturnType<typeof user>>;

const question = (id: string, title = id) => ({ id, type: "text", title });
const addQuestion = (a: Admin, id: string) =>
  a.client.callTool({
    name: "add_question",
    arguments: { formId: a.formId, parentId: "s_main", question: question(id) },
  });

const api = (path: string, cookie?: string, init: RequestInit = {}) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      ...init,
      headers: {
        origin: baseUrl,
        ...(cookie ? { cookie } : {}),
        "content-type": "application/json",
      },
    }),
  );
const postJson = (path: string, cookie: string | undefined, body?: unknown) =>
  api(path, cookie, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("event stream", () => {
  test("delivers draft_changed after an MCP add_question", async () => {
    const a = await user("Ada", "ada@example.com");
    const controller = new AbortController();
    const res = await app.handle(
      new Request(`http://localhost/api/forms/${a.formId}/events`, {
        headers: { cookie: a.cookie },
        signal: controller.signal,
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    await addQuestion(a, "q_name");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    const deadline = Date.now() + 3000;
    while (!seen.includes("draft_changed") && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value);
    }
    controller.abort();
    expect(seen).toContain('"type":"draft_changed"');
  });

  test("requires sign-in and the caller's workspace", async () => {
    const a = await user("Ada", "ada@example.com");
    const b = await user("Bob", "bob@example.com");
    expect((await api(`/api/forms/${a.formId}/events`)).status).toBe(401);
    expect((await api(`/api/forms/${a.formId}/events`, b.cookie)).status).toBe(404);
  });
});

describe("status and activity", () => {
  test("status reports issues, tests and blockers", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_name");
    const res = await api(`/api/forms/${a.formId}/status`, a.cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, any>;
    expect(body.publishable).toBe(false);
    expect(body.blockers).toEqual([
      { code: "no_test_cases", params: { count: 0 }, message: "no test cases" },
    ]);
    expect(body.tests.results).toEqual([]);
    expect(Array.isArray(body.issues)).toBe(true);
  });

  test("status blockers carry the ids behind them; results carry TestCase ids", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    const failing = await db.testCase.create({
      data: { formId: a.formId, name: "bad", answers: {}, expect: { hidden: ["q_one"] } },
    });
    const body = (await (await api(`/api/forms/${a.formId}/status`, a.cookie)).json()) as any;
    const blocker = body.blockers.find((b: any) => b.code === "failing_tests");
    expect(blocker.params).toEqual({ count: 1, testCaseIds: [failing.id] });
    expect(blocker.message).toBe("1 failing test(s)");
    expect(body.tests.results).toEqual([
      expect.objectContaining({ id: failing.id, name: "bad", passed: false }),
    ]);
  });

  test("activity is newest first and honours limit", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    await addQuestion(a, "q_two");
    const all = (await (await api(`/api/forms/${a.formId}/activity`, a.cookie)).json()) as {
      entries: { kind: string; params: unknown; message: string; revisionId: string | null }[];
    };
    expect(all.entries.map((e) => e.message).slice(0, 2)).toEqual(["added q_two", "added q_one"]);
    expect(all.entries[0]).toMatchObject({ kind: "add_question", params: { questionId: "q_two" } });
    expect(all.entries[0]!.revisionId).toBeString();
    const one = (await (await api(`/api/forms/${a.formId}/activity?limit=1`, a.cookie)).json()) as {
      entries: unknown[];
    };
    expect(one.entries).toHaveLength(1);
  });
});

describe("comments and feedback", () => {
  test("create, list, get_feedback, resolve_feedback", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_name");
    const base = `/api/forms/${a.formId}/comments`;

    const made = await postJson(base, a.cookie, {
      questionId: "q_name",
      body: "Ask for last name too",
    });
    expect(made.status).toBe(200);
    const comment = (await made.json()) as { id: string; status: string };
    expect(comment.status).toBe("open");
    await postJson(base, a.cookie, {
      kind: "wrong_path",
      body: "q_name should not show",
      answers: { q_other: "x" },
    });

    const listed = (await (await api(base, a.cookie)).json()) as { comments: { kind: string }[] };
    expect(listed.comments.map((c) => c.kind)).toEqual(["comment", "wrong_path"]);

    const feedback = payload(
      await a.client.callTool({ name: "get_feedback", arguments: { formId: a.formId } }),
    );
    expect(feedback.open).toHaveLength(2);
    const first = feedback.open.find((i: any) => i.kind === "comment");
    expect(first.question.title).toBe("q_name");
    expect(first.body).toBe("Ask for last name too");
    const wrong = feedback.open.find((i: any) => i.kind === "wrong_path");
    expect(wrong.answers).toEqual({ q_other: "x" });

    const resolved = await a.client.callTool({
      name: "resolve_feedback",
      arguments: { formId: a.formId, commentId: first.commentId, resolution: "Added q_last_name" },
    });
    expect((resolved as Tool).isError).toBeFalsy();
    const after = payload(
      await a.client.callTool({ name: "get_feedback", arguments: { formId: a.formId } }),
    );
    expect(after.open).toHaveLength(1);
    const stored = (await (await api(base, a.cookie)).json()) as {
      comments: { id: string; status: string; resolution: string | null }[];
    };
    expect(stored.comments.find((c) => c.id === first.commentId)).toMatchObject({
      status: "resolved",
      resolution: "Added q_last_name",
    });
  });

  test("resolving through the page works and rejects unknown questions", async () => {
    const a = await user("Ada", "ada@example.com");
    const base = `/api/forms/${a.formId}/comments`;
    expect((await postJson(base, a.cookie, { questionId: "q_nope", body: "x" })).status).toBe(400);
    const comment = (await (await postJson(base, a.cookie, { body: "general" })).json()) as {
      id: string;
    };
    const res = await postJson(`${base}/${comment.id}/resolve`, a.cookie, { resolution: "done" });
    expect(((await res.json()) as { status: string }).status).toBe("resolved");
  });

  test("comments_changed is published", async () => {
    const a = await user("Ada", "ada@example.com");
    const { subscribe } = await import("./events");
    const events: string[] = [];
    const off = subscribe(a.formId, (e) => events.push(e.type));
    await postJson(`/api/forms/${a.formId}/comments`, a.cookie, { body: "hi" });
    off();
    expect(events).toEqual(["comments_changed"]);
  });
});

describe("history", () => {
  test("activity links to the revision it produced; operations are structured", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    const rev = await db.revision.findFirstOrThrow({ where: { formId: a.formId } });
    expect(rev.operations).toEqual([
      { type: "add_question", ids: ["q_one"], detail: { questionId: "q_one", parentId: "s_main" } },
    ]);
    const entry = await db.activityEntry.findFirstOrThrow({
      where: { formId: a.formId, kind: "add_question" },
    });
    expect(entry.revisionId).toBe(rev.id);
    const created = await db.activityEntry.findFirstOrThrow({
      where: { formId: a.formId, kind: "form_created" },
    });
    expect(created.revisionId).toBeNull();
    expect(created.params).toEqual({ title: "Ada's form" });
  });

  test("history merges revisions with unlinked activity, newest first, and marks published ones", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    await addQuestion(a, "q_two");
    const first = await db.revision.findFirstOrThrow({ where: { formId: a.formId, number: 1 } });
    // Version 1 is the document of revision 1, published between the two revisions' lifetimes.
    await db.version.create({
      data: {
        formId: a.formId,
        number: 1,
        revisionNumber: first.number,
        document: first.document as object,
        publishedAt: new Date(),
      },
    });
    await db.activityEntry.create({
      data: { formId: a.formId, kind: "published", params: { version: 1 } },
    });

    const body = (await (await api(`/api/forms/${a.formId}/history`, a.cookie)).json()) as {
      items: any[];
    };
    const times = body.items.map((i) =>
      Date.parse(i.kind === "revision" ? i.createdAt : i.activity.createdAt),
    );
    expect(times).toEqual([...times].sort((x, y) => y - x));
    const revisions = body.items.filter((i) => i.kind === "revision");
    expect(revisions.map((r) => [r.number, r.publishedAsVersion])).toEqual([
      [2, null],
      [1, 1],
    ]);
    expect(revisions[0].operations[0]).toMatchObject({ type: "add_question", ids: ["q_two"] });
    expect(revisions[0].activity.map((x: any) => x.message)).toEqual(["added q_two"]);
    const loose = body.items.filter((i) => i.kind === "activity").map((i) => i.activity.message);
    expect(loose).toEqual(expect.arrayContaining(["published v1", 'created form "Ada\'s form"']));
    expect(loose).not.toContain("added q_one");
  });

  test("publishedAsVersion comes from the Revision stored on the Version", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    await addQuestion(a, "q_two");
    // Document deliberately differs from every Revision: only the stored number can link them.
    await db.version.create({
      data: {
        formId: a.formId,
        number: 1,
        revisionNumber: 2,
        document: { schemaVersion: 1, title: "x", sections: [] },
      },
    });
    const body = (await (await api(`/api/forms/${a.formId}/history`, a.cookie)).json()) as {
      items: any[];
    };
    const revisions = body.items.filter((i) => i.kind === "revision");
    expect(revisions.map((r) => [r.number, r.publishedAsVersion])).toEqual([
      [2, 1],
      [1, null],
    ]);
  });

  test("auth: history needs a session and is workspace-scoped", async () => {
    const a = await user("Ada", "ada@example.com");
    const b = await user("Bob", "bob@example.com");
    expect((await api(`/api/forms/${a.formId}/history`)).status).toBe(401);
    expect((await api(`/api/forms/${a.formId}/history`, b.cookie)).status).toBe(404);
  });
});

describe("revisions", () => {
  test("revert copies the old document into the Draft as a new Revision", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one"); // revision 1
    await addQuestion(a, "q_two"); // revision 2

    const list = (await (await api(`/api/forms/${a.formId}/revisions`, a.cookie)).json()) as {
      revisions: { number: number; authorLabel: string }[];
    };
    expect(list.revisions.map((r) => r.number)).toEqual([2, 1]);
    expect(list.revisions[0]!.authorLabel).toBe("Ada's AI");

    const old = (await (await api(`/api/forms/${a.formId}/revisions/1`, a.cookie)).json()) as {
      document: { sections: { questions: { id: string }[] }[] };
    };
    expect(old.document.sections[0]!.questions.map((q) => q.id)).toEqual(["q_one"]);

    const res = await postJson(`/api/forms/${a.formId}/revisions/1/revert`, a.cookie);
    expect(((await res.json()) as { revision: number }).revision).toBe(3);

    const form = (await (await api(`/api/forms/${a.formId}`, a.cookie)).json()) as {
      document: { sections: { questions: { id: string }[] }[] };
    };
    expect(form.document.sections[0]!.questions.map((q) => q.id)).toEqual(["q_one"]);
    const after = (await (await api(`/api/forms/${a.formId}/revisions`, a.cookie)).json()) as {
      revisions: { number: number; authorLabel: string }[];
    };
    expect(after.revisions[0]).toMatchObject({
      number: 3,
      authorLabel: "Ada",
      operations: [{ type: "revert", ids: [], detail: { toRevision: 1 } }],
    });
    const reverted = await db.activityEntry.findFirstOrThrow({
      where: { formId: a.formId, kind: "revert" },
    });
    expect(reverted.params).toEqual({ toRevision: 1 });
    expect(reverted.revisionId).toBeString();
    // the older revision is untouched
    const two = (await (await api(`/api/forms/${a.formId}/revisions/2`, a.cookie)).json()) as {
      document: { sections: { questions: unknown[] }[] };
    };
    expect(two.document.sections[0]!.questions).toHaveLength(2);
  });

  test("MCP revert restores and records the AI as author", async () => {
    const a = await user("Ada", "ada@example.com");
    await addQuestion(a, "q_one");
    await addQuestion(a, "q_two");
    const result = payload(
      await a.client.callTool({ name: "revert", arguments: { formId: a.formId, revision: 1 } }),
    );
    expect(result.revision).toBe(3);
    expect(result.tree).not.toContain("q_two");
    const missing = await a.client.callTool({
      name: "revert",
      arguments: { formId: a.formId, revision: 99 },
    });
    expect((missing as Tool).isError).toBe(true);
  });
});

describe("workspace isolation", () => {
  test("another workspace gets 404, signed out gets 401", async () => {
    const a = await user("Ada", "ada@example.com");
    const b = await user("Bob", "bob@example.com");
    await addQuestion(a, "q_one");
    const comment = (await (
      await postJson(`/api/forms/${a.formId}/comments`, a.cookie, { body: "x" })
    ).json()) as { id: string };

    const reads = ["status", "activity", "comments", "revisions", "revisions/1"];
    for (const path of reads) {
      expect((await api(`/api/forms/${a.formId}/${path}`, b.cookie)).status).toBe(404);
      expect((await api(`/api/forms/${a.formId}/${path}`)).status).toBe(401);
    }
    const writes = [
      [`/api/forms/${a.formId}/comments`, { body: "x" }],
      [`/api/forms/${a.formId}/comments/${comment.id}/resolve`, {}],
      [`/api/forms/${a.formId}/revisions/1/revert`, undefined],
    ] as const;
    for (const [path, body] of writes) {
      expect((await postJson(path, b.cookie, body)).status).toBe(404);
      expect((await postJson(path, undefined, body)).status).toBe(401);
    }

    // Bob's AI cannot touch Ada's feedback or history either.
    const feedback = await b.client.callTool({
      name: "get_feedback",
      arguments: { formId: a.formId },
    });
    expect((feedback as Tool).isError).toBe(true);
    const revert = await b.client.callTool({
      name: "revert",
      arguments: { formId: a.formId, revision: 1 },
    });
    expect((revert as Tool).isError).toBe(true);
    const stillTwo = (await (await api(`/api/forms/${a.formId}/revisions`, a.cookie)).json()) as {
      revisions: unknown[];
    };
    expect(stillTwo.revisions).toHaveLength(1);
  });
});
