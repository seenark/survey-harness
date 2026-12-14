import { beforeEach, describe, expect, test } from "bun:test";
import { getEncoding } from "js-tiktoken";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { mcpClient } from "./mcp/test-client";
import { auth, db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const app = createApp({ db, auth, storage, baseUrl });

beforeEach(() => resetDb(db));

async function connect(scope?: string) {
  const signedIn = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
  const { accessToken } = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName: "Claude",
    baseUrl,
    scope,
  });
  return mcpClient(app, baseUrl, accessToken);
}

const ORDER = [
  "list_forms",
  "create_form",
  "get_form",
  "edit_form",
  "add_image",
  "read_skill",
  "simulate",
  "manage_tests",
  "check_form",
  "feedback",
  "revert",
  "request_publish",
];
const READ = ["list_forms", "get_form", "read_skill", "simulate", "check_form"];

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
            protocolVersion: "2025-11-25",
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
});

describe("tools/list", () => {
  test("a 2025-11-25 client initializes, gets instructions and lists the 12 tools in fixed order", async () => {
    const client = await connect();
    const init = await client.initialize();
    expect(init.result.protocolVersion).toBe("2025-11-25");
    expect(init.result.instructions).toContain("read_skill");
    expect((await client.listTools()).map((t) => t.name)).toEqual(ORDER);
  });

  test("definitions stay within 5000 o200k tokens", async () => {
    const tools = await (await connect()).listTools();
    const total = getEncoding("o200k_base").encode(JSON.stringify(tools)).length;
    expect(total).toBeLessThanOrEqual(5000);
  });

  test("a read-only token sees only read tools", async () => {
    const client = await connect("forms:read");
    expect((await client.listTools()).map((t) => t.name)).toEqual(
      ORDER.filter((n) => READ.includes(n)),
    );
  });

  test("a write tool called with a read-only token is a 403 step-up challenge", async () => {
    const client = await connect("forms:read");
    const res = await client.post("tools/call", {
      name: "create_form",
      arguments: { title: "S" },
    });
    expect(res.status).toBe(403);
    const challenge = res.headers.get("www-authenticate")!;
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain('scope="forms:read forms:write"');
    expect(challenge).toContain(
      `resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(await db.form.count()).toBe(0);
  });

  test("a read-only token can still call read tools", async () => {
    const client = await connect("forms:read");
    const res = await client.call("list_forms");
    expect(res.isError).toBe(false);
    expect(res.data.forms).toEqual([]);
  });
});
