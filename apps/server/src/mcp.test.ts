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

async function user(name: string, email: string, clientName = `${name}'s AI`) {
  const signedIn = await createSignedInUser(auth, { name, email });
  const { accessToken, clientId } = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName,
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
  return { ...signedIn, client, clientId, accessToken, clientName };
}

const addQuestion = (
  client: Client,
  formId: string,
  parentId: string,
  question: Record<string, unknown>,
) => client.callTool({ name: "add_question", arguments: { formId, parentId, question } });

describe("MCP authoring", () => {
  test("lists the authoring tools", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      expect.arrayContaining(["add_question", "create_form", "describe_schema", "get_form"]),
    );
  });

  test("create_form, add_question twice, get_form shows both", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const created = payload(
      await client.callTool({ name: "create_form", arguments: { title: "Survey" } }),
    );
    expect(created.previewUrl).toBe(`${baseUrl}/forms/${created.formId}/preview`);

    const first = await addQuestion(client, created.formId, "s_main", {
      id: "q_has_car",
      type: "single_choice",
      title: "Do you have a car?",
      options: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    });
    expect(payload(first).tree).toContain("q_has_car");
    await addQuestion(client, created.formId, "q_has_car", {
      id: "q_plate",
      type: "text",
      title: "Plate number",
      show_if: "q_has_car == 'yes'",
    });

    const got = payload(
      await client.callTool({ name: "get_form", arguments: { formId: created.formId } }),
    );
    expect(got.document.sections[0].questions[0].id).toBe("q_has_car");
    expect(got.document.sections[0].questions[0].children[0].id).toBe("q_plate");
    expect(got.tree).toContain("q_plate");
  });

  test("each write records a Revision with the OAuth client label", async () => {
    const { client, clientId } = await user("Ada", "ada@example.com", "Claude");
    const { formId } = payload(
      await client.callTool({ name: "create_form", arguments: { title: "S" } }),
    );
    await addQuestion(client, formId, "s_main", { id: "q_a", type: "text", title: "A" });
    await addQuestion(client, formId, "s_main", { id: "q_b", type: "text", title: "B" });
    const revisions = await db.revision.findMany({ where: { formId }, orderBy: { number: "asc" } });
    expect(revisions.map((r) => r.number)).toEqual([1, 2]);
    expect(revisions.every((r) => r.authorKind === "ai" && r.authorLabel === "Claude")).toBe(true);
    expect(revisions.every((r) => r.authorClientId === clientId)).toBe(true);
    expect(await db.activityEntry.count({ where: { formId } })).toBeGreaterThanOrEqual(3);
  });

  test("engine errors come back as tool errors with a suggested fix", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const { formId } = payload(
      await client.callTool({ name: "create_form", arguments: { title: "S" } }),
    );
    const result = await addQuestion(client, formId, "s_nope", {
      id: "q_a",
      type: "text",
      title: "A",
    });
    expect((result as Tool).isError).toBe(true);
    expect(payload(result).suggested_fix).toContain("s_main");
    expect(await db.revision.count({ where: { formId } })).toBe(0);
  });

  test("describe_schema returns the Form JSON Schema and Condition rules", async () => {
    const { client } = await user("Ada", "ada@example.com");
    const out = payload(await client.callTool({ name: "describe_schema", arguments: {} }));
    expect(out.jsonSchema.type).toBe("object");
    expect(out.conditionLanguage).toContain("UNSET");
  });

  test("a token from user B cannot read user A's form", async () => {
    const a = await user("Ada", "ada@example.com");
    const b = await user("Bob", "bob@example.com");
    const { formId } = payload(
      await a.client.callTool({ name: "create_form", arguments: { title: "S" } }),
    );
    const result = await b.client.callTool({ name: "get_form", arguments: { formId } });
    expect((result as Tool).isError).toBe(true);
    const write = await addQuestion(b.client, formId, "s_main", {
      id: "q_a",
      type: "text",
      title: "A",
    });
    expect((write as Tool).isError).toBe(true);
    expect(await db.revision.count({ where: { formId } })).toBe(0);
  });
});

describe("MCP authorization", () => {
  const initialize = (headers: Record<string, string> = {}) =>
    app.handle(
      new Request(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...headers,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "t", version: "1" },
          },
        }),
      }),
    );

  test("no token: 401 pointing at the protected resource metadata", async () => {
    const res = await initialize();
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      `resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/mcp"`,
    );
  });

  test("invalid token: 401 with invalid_token", async () => {
    const res = await initialize({ authorization: "Bearer not-a-token" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("invalid_token");
  });

  test("well-known endpoints describe the provider and the resource", async () => {
    const get = async (path: string) => {
      const res = await app.handle(new Request(`${baseUrl}${path}`));
      expect(res.status).toBe(200);
      return (await res.json()) as Record<string, any>;
    };
    for (const path of [
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
    ]) {
      const meta = await get(path);
      expect(meta.issuer).toBe(`${baseUrl}/api/auth`);
      expect(meta.registration_endpoint).toBe(`${baseUrl}/api/auth/oauth2/register`);
      expect(meta.code_challenge_methods_supported).toContain("S256");
    }
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ]) {
      const meta = await get(path);
      expect(meta.resource).toBe(`${baseUrl}/mcp`);
      expect(meta.authorization_servers).toEqual([`${baseUrl}/api/auth`]);
    }
  });
});
