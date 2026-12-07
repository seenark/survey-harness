import type { Auth } from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";

/** Empties every table so each test starts from a clean database. */
export async function resetDb(db: Database) {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE "workspace", "session", "account", "verification", "user", "oauthClient" CASCADE`,
  );
}

async function sign(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Buffer.from(sig).toString("base64");
}

/**
 * Creates a user through Better Auth's internal adapter (so create hooks run, as
 * on a real first sign-in) plus a live session; returns the Cookie header value.
 */
export async function createSignedInUser(
  auth: Auth,
  { name, email }: { name: string; email: string },
) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { name, email, emailVerified: true },
    { method: "oauth", oauth: { providerId: "google" } },
  );
  const session = await ctx.internalAdapter.createSession(user.id, false);
  const signature = await sign(session.token, ctx.secret);
  const cookie = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
  return { user, cookie };
}

export type OAuthTokenRequest = {
  /** Cookie of the user the AI client acts for (from createSignedInUser). */
  cookie: string;
  clientName: string;
  baseUrl: string;
};

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/**
 * Runs the real MCP OAuth flow in-process: dynamic client registration, authorize with PKCE for the
 * signed-in user (consent pre-approved), code exchange. Returns the access token and client id.
 */
export async function issueMcpAccessToken(
  app: { handle: (request: Request) => Promise<Response> | Response },
  db: Database,
  { cookie, clientName, baseUrl }: OAuthTokenRequest,
) {
  const call = (path: string, init: RequestInit = {}) =>
    app.handle(new Request(`${baseUrl}${path}`, { redirect: "manual", ...init }));
  const redirectUri = "http://localhost:8123/callback";
  const resource = `${baseUrl}/mcp`;

  const registered = await call("/api/auth/oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  if (!registered.ok) throw new Error(`register failed: ${await registered.text()}`);
  const { client_id: clientId } = (await registered.json()) as { client_id: string };
  // Stand-in for the user clicking "Allow" on the consent page.
  await db.oauthClient.update({ where: { clientId }, data: { skipConsent: true } });

  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: "openid offline_access",
    state: "s",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource,
  });
  const authorized = await call(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie } });
  const location = authorized.headers.get("location");
  const code = location ? new URL(location).searchParams.get("code") : null;
  if (!code) throw new Error(`authorize gave no code: ${authorized.status} ${location}`);

  const tokenRes = await call("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      client_id: clientId,
      redirect_uri: redirectUri,
      resource,
    }),
  });
  if (tokenRes.status !== 200) throw new Error(`token failed: ${await tokenRes.text()}`);
  const { access_token: accessToken } = (await tokenRes.json()) as { access_token: string };
  return { accessToken, clientId };
}
