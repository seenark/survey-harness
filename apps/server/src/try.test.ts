import { beforeEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { createApp } from "./app";
import { getDraftStatus } from "./domain/status";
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
  const formId = created.formId as string;
  const added = await client.callTool({
    name: "add_question",
    arguments: {
      formId,
      parentId: "s_main",
      question: { id: "q_name", type: "text", title: "Name", required: true },
    },
  });
  expect((added as Tool).isError).toBeFalsy();
  return { ...signedIn, client, formId };
}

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
  api(path, cookie, { method: "POST", body: JSON.stringify(body) });

describe("test responses", () => {
  test("are stored against the Draft and never show up among Responses", async () => {
    const a = await user("Ann", "ann@example.com");
    const res = await postJson(`/api/forms/${a.formId}/test-responses`, a.cookie, {
      answers: { q_name: "Ann", q_unknown: "dropped" },
    });
    expect(res.status).toBe(201);

    const list = (await (
      await api(`/api/forms/${a.formId}/test-responses`, a.cookie)
    ).json()) as any;
    expect(list.count).toBe(1);
    expect(list.testResponses[0].answers).toEqual({ q_name: "Ann" });
    expect(await db.response.count({ where: { formId: a.formId } })).toBe(0);
  });

  test("rejects a missing required answer with 422 and stores nothing", async () => {
    const a = await user("Ann", "ann@example.com");
    const res = await postJson(`/api/forms/${a.formId}/test-responses`, a.cookie, { answers: {} });
    expect(res.status).toBe(422);
    const body = (await res.json()) as any;
    expect(body.errors[0].questionId).toBe("q_name");
    expect(await db.testResponse.count({ where: { formId: a.formId } })).toBe(0);
  });

  test("lists newest first", async () => {
    const a = await user("Ann", "ann@example.com");
    for (const n of ["first", "second"]) {
      await postJson(`/api/forms/${a.formId}/test-responses`, a.cookie, { answers: { q_name: n } });
    }
    const list = (await (
      await api(`/api/forms/${a.formId}/test-responses`, a.cookie)
    ).json()) as any;
    expect(list.testResponses.map((r: any) => r.answers.q_name)).toEqual(["second", "first"]);
  });
});

describe("save as test", () => {
  test("creates a TestCase that run_tests sees, and logs the activity", async () => {
    const a = await user("Ann", "ann@example.com");
    const res = await postJson(`/api/forms/${a.formId}/test-cases`, a.cookie, {
      name: "name is asked",
      answers: { q_name: "Ann" },
      expect: { visible: ["q_name"], required: ["q_name"] },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ created: true, passed: true });

    const status = await getDraftStatus(db, a.formId);
    expect(status!.tests.results.map((r) => [r.name, r.passed])).toEqual([["name is asked", true]]);

    const run = payload(
      await a.client.callTool({ name: "run_tests", arguments: { formId: a.formId } }),
    );
    expect(JSON.stringify(run)).toContain("name is asked");

    const activity = (await (await api(`/api/forms/${a.formId}/activity`, a.cookie)).json()) as any;
    expect(activity.entries.map((e: any) => e.message)).toContain(
      'saved test "name is asked" from try mode',
    );
  });

  test("rejects unknown question ids", async () => {
    const a = await user("Ann", "ann@example.com");
    const res = await postJson(`/api/forms/${a.formId}/test-cases`, a.cookie, {
      name: "bad",
      answers: { nope: "x" },
      expect: {},
    });
    expect(res.status).toBe(400);
    expect(await db.testCase.count({ where: { formId: a.formId } })).toBe(0);
  });
});

describe("workspace isolation", () => {
  test("another workspace gets 404 and 401 without a session", async () => {
    const a = await user("Ann", "ann@example.com");
    const b = await user("Bob", "bob@example.com");
    const paths = [
      ["GET", `/api/forms/${a.formId}/test-responses`],
      ["POST", `/api/forms/${a.formId}/test-responses`],
      ["POST", `/api/forms/${a.formId}/test-cases`],
    ] as const;
    const bodies: Record<string, unknown> = {
      "test-responses": { answers: { q_name: "x" } },
      "test-cases": { name: "n", answers: {}, expect: {} },
    };
    for (const [method, path] of paths) {
      const body = method === "POST" ? bodies[path.split("/").pop()!] : undefined;
      const init = { method, body: body ? JSON.stringify(body) : undefined };
      expect((await api(path, b.cookie, init)).status).toBe(404);
      expect((await api(path, undefined, init)).status).toBe(401);
    }
    expect(await db.testResponse.count({ where: { formId: a.formId } })).toBe(0);
    expect(await db.testCase.count({ where: { formId: a.formId } })).toBe(0);
  });
});
