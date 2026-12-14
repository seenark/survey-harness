import { afterAll, describe, expect, test } from "bun:test";
import { createAuth } from "@coforms/auth";

import { createApp } from "./app";
import { ENV } from "./env.server";
import { db, storage } from "./services";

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

describe("/mcp rate limit", () => {
  test("429 with Retry-After after 120 requests per token", async () => {
    const hit = () => call("/mcp", { headers: { authorization: "Bearer limit-test" } });
    for (let i = 0; i < 120; i++) expect((await hit()).status).toBe(401);
    const limited = await hit();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    const other = await call("/mcp", { headers: { authorization: "Bearer other" } });
    expect(other.status).toBe(401);
  });
});
