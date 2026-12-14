import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createAuth } from "@coforms/auth";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { db, storage } from "./services";
import { createSignedInUser, issueMcpAccessToken, resetDb } from "./test-support";

const baseUrl = ENV.BETTER_AUTH_URL.replace(/\/+$/, "");
const CLIENT_ID = "https://client.example.com/oauth/client.json";
const REDIRECT = "http://127.0.0.1:8123/callback";

// The client's metadata document, served locally; the test fetcher routes the https client_id here.
const metadata = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch: () =>
    Response.json({
      client_id: CLIENT_ID,
      client_name: "Test Agent",
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    }),
});
afterAll(() => void metadata.stop(true));

const auth = createAuth(ENV, db, [], () =>
  fetch(`http://127.0.0.1:${metadata.port}/`, { redirect: "manual" }),
);
const app = createApp({ db, auth, storage, baseUrl });
beforeEach(() => resetDb(db));
const call = (path: string, init: RequestInit = {}) =>
  app.handle(new Request(`${baseUrl}${path}`, { redirect: "manual", ...init }));

describe("CIMD-only authorization", () => {
  test("authorization server metadata advertises CIMD and no registration", async () => {
    const res = await call("/.well-known/oauth-authorization-server/api/auth");
    const meta = (await res.json()) as Record<string, any>;
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(meta.token_endpoint_auth_methods_supported).toContain("none");
    expect(meta.authorization_response_iss_parameter_supported).toBe(true);
    expect(meta.registration_endpoint).toBeUndefined();
  });

  test("protected resource metadata lists exactly the forms scopes", async () => {
    const meta = (await (await call("/.well-known/oauth-protected-resource/mcp")).json()) as {
      scopes_supported: string[];
    };
    expect(meta.scopes_supported).toEqual(["forms:read", "forms:write"]);
  });

  test("dynamic client registration is refused", async () => {
    const res = await call("/api/auth/oauth2/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "x", redirect_uris: [REDIRECT] }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  test("a CIMD client_id is accepted up to the login redirect, on any loopback port", async () => {
    const query = new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: "code",
      redirect_uri: "http://127.0.0.1:54321/callback",
      scope: "forms:read",
      state: "s",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      resource: `${baseUrl}/mcp`,
    });
    const res = await call(`/api/auth/oauth2/authorize?${query}`);
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!, baseUrl).pathname).toBe("/login");
  });
});

describe("client management endpoints", () => {
  test("a signed-in user cannot create, update, rotate or delete OAuth clients", async () => {
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const post = (path: string, body: unknown) =>
      call(`/api/auth/oauth2/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: ada.cookie, origin: baseUrl },
        body: JSON.stringify(body),
      });
    const res = await post("create-client", {
      client_name: "evil",
      redirect_uris: ["https://evil.example.com/cb"],
    });
    expect(res.status).toBe(401);
    expect(await db.oauthClient.count({ where: { name: "evil" } })).toBe(0);
    expect((await post("delete-client", { client_id: CLIENT_ID })).status).toBeGreaterThanOrEqual(
      400,
    );
  });

  test("the public client lookup used by the consent page still works", async () => {
    await call(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: "code",
        redirect_uri: REDIRECT,
        scope: "forms:read",
        code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        code_challenge_method: "S256",
        resource: `${baseUrl}/mcp`,
      })}`,
    );
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const res = await call(
      `/api/auth/oauth2/public-client?client_id=${encodeURIComponent(CLIENT_ID)}`,
      { headers: { cookie: ada.cookie } },
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).client_name).toBe("Test Agent");
  });
});

describe("/mcp rate limit and DPoP", () => {
  const mcp = (headers: Record<string, string>) =>
    call("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: "{}",
    });

  test("429 with Retry-After after 120 requests per verified token; other tokens unaffected", async () => {
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const bob = await createSignedInUser(auth, { name: "Bob", email: "bob@example.com" });
    const issue = (cookie: string) =>
      issueMcpAccessToken(app, db, { cookie, clientName: "Claude", baseUrl });
    const [a, b] = [await issue(ada.cookie), await issue(bob.cookie)];
    const hit = (token: string) => mcp({ authorization: `Bearer ${token}` });
    for (let i = 0; i < 120; i++) expect((await hit(a.accessToken)).status).not.toBe(429);
    const limited = await hit(a.accessToken);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await hit(b.accessToken)).status).not.toBe(429);
  });

  test("garbage tokens are limited per IP after 60 failures, other IPs unaffected", async () => {
    const fail = (ip: string) => mcp({ authorization: "Bearer garbage", "cf-connecting-ip": ip });
    for (let i = 0; i < 60; i++) expect((await fail("203.0.113.7")).status).toBe(401);
    const limited = await fail("203.0.113.7");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await fail("203.0.113.8")).status).toBe(401);
  });

  test("the DPoP scheme is refused with a 401", async () => {
    const ada = await createSignedInUser(auth, { name: "Ada", email: "ada@example.com" });
    const { accessToken } = await issueMcpAccessToken(app, db, {
      cookie: ada.cookie,
      clientName: "Claude",
      baseUrl,
    });
    const res = await mcp({ authorization: `DPoP ${accessToken}`, dpop: "x" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toStartWith("Bearer");
  });
});
