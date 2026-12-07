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

async function user(name: string, email: string, clientName: string) {
  const signedIn = await createSignedInUser(auth, { name, email });
  const issued = await issueMcpAccessToken(app, db, {
    cookie: signedIn.cookie,
    clientName,
    baseUrl,
  });
  return { ...signedIn, ...issued };
}

const mcpInitialize = (accessToken: string) =>
  app.handle(
    new Request(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${accessToken}`,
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

const api = (path: string, cookie: string, method = "GET") =>
  app.handle(new Request(`${baseUrl}${path}`, { method, headers: { cookie, origin: baseUrl } }));

type ClientRow = { clientId: string; name: string; createdAt: string; lastUsedAt: string | null };
const listClients = async (cookie: string) =>
  ((await (await api("/api/oauth-clients", cookie)).json()) as { clients: ClientRow[] }).clients;

describe("connected AI clients", () => {
  test("requires sign-in", async () => {
    expect((await app.handle(new Request(`${baseUrl}/api/oauth-clients`))).status).toBe(401);
    expect(
      (
        await app.handle(
          new Request(`${baseUrl}/api/oauth-clients/x`, {
            method: "DELETE",
            headers: { origin: baseUrl },
          }),
        )
      ).status,
    ).toBe(401);
  });

  test("lists the clients the user authorised, with last use, and hides other users' clients", async () => {
    const ada = await user("Ada", "ada@example.com", "Claude Desktop");
    const bob = await user("Bob", "bob@example.com", "Bob's AI");

    const mine = await listClients(ada.cookie);
    expect(mine.map((c) => c.name)).toEqual(["Claude Desktop"]);
    expect(mine[0]!.clientId).toBe(ada.clientId);
    expect(mine[0]!.lastUsedAt).not.toBeNull(); // token issue counts as use
    expect((await listClients(bob.cookie)).map((c) => c.clientId)).toEqual([bob.clientId]);
  });

  test("revoking makes the same bearer token get 401 on /mcp, and only for that client", async () => {
    const ada = await user("Ada", "ada@example.com", "Claude Desktop");
    const bob = await user("Bob", "bob@example.com", "Bob's AI");
    expect((await mcpInitialize(ada.accessToken)).status).toBe(200);

    expect((await api(`/api/oauth-clients/${ada.clientId}`, ada.cookie, "DELETE")).status).toBe(
      200,
    );

    const after = await mcpInitialize(ada.accessToken);
    expect(after.status).toBe(401);
    expect(after.headers.get("www-authenticate")).toContain("invalid_token");
    expect(await listClients(ada.cookie)).toEqual([]);
    expect((await mcpInitialize(bob.accessToken)).status).toBe(200);
  });

  test("a user cannot revoke another user's client", async () => {
    const ada = await user("Ada", "ada@example.com", "Claude Desktop");
    const bob = await user("Bob", "bob@example.com", "Bob's AI");
    expect((await api(`/api/oauth-clients/${ada.clientId}`, bob.cookie, "DELETE")).status).toBe(
      404,
    );
    expect((await mcpInitialize(ada.accessToken)).status).toBe(200);
  });

  test("lastUsedAt follows the client's latest Revision", async () => {
    const ada = await user("Ada", "ada@example.com", "Claude Desktop");
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        fetch: (input, init) =>
          Promise.resolve(app.handle(new Request(input instanceof URL ? input.href : input, init))),
        requestInit: { headers: { authorization: `Bearer ${ada.accessToken}` } },
      }),
    );
    const before = (await listClients(ada.cookie))[0]!.lastUsedAt!;
    const created = await client.callTool({ name: "create_form", arguments: { title: "S" } });
    const first = (created.content as { text: string }[])[0]!;
    const { formId } = JSON.parse(first.text) as { formId: string };
    await client.callTool({ name: "set_title", arguments: { formId, title: "T" } });
    const after = (await listClients(ada.cookie))[0]!.lastUsedAt!;
    expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
  });
});
