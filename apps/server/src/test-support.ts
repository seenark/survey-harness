import type { Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";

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
  /** Space-separated scopes to request. Default: full access. */
  scope?: string;
};

const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/**
 * Runs the real MCP OAuth flow in-process for a CIMD-style client: the client row is inserted directly
 * (what the metadata fetch would have created; registration is off), then authorize with PKCE for the
 * signed-in user (consent pre-approved) and code exchange. Returns the access token and client id.
 */
export async function issueMcpAccessToken(
  app: { handle: (request: Request) => Promise<Response> | Response },
  db: Database,
  { cookie, clientName, baseUrl, scope = "forms:read forms:write" }: OAuthTokenRequest,
) {
  // Better Auth rate-limits per IP; a fresh address per flow keeps many test users from tripping it.
  const ip = Array.from(crypto.getRandomValues(new Uint8Array(4))).join(".");
  const call = (path: string, init: RequestInit = {}) =>
    app.handle(
      new Request(`${baseUrl}${path}`, {
        redirect: "manual",
        ...init,
        headers: { ...init.headers, "x-forwarded-for": ip },
      }),
    );
  const redirectUri = "http://localhost:8123/callback";
  const resource = `${baseUrl}/mcp`;

  const sessionToken = decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;
  const { userId } = await db.session.findFirstOrThrow({
    where: { token: sessionToken },
    select: { userId: true },
  });
  const clientId = `https://client-${crypto.randomUUID()}.example.com/oauth/client.json`;
  await db.oauthClient.create({
    data: {
      id: crypto.randomUUID(),
      clientId,
      name: clientName,
      redirectUris: [redirectUri],
      scopes: ["openid", "forms:read", "forms:write"],
      tokenEndpointAuthMethod: "none",
      grantTypes: ["authorization_code"],
      responseTypes: ["code"],
      requirePKCE: true,
      // Stand-in for the user clicking "Allow" on the consent page: a consent row, which
      // is also what keeps the token valid until the client is revoked.
      skipConsent: true,
      oauthconsents: {
        create: {
          id: crypto.randomUUID(),
          userId,
          scopes: scope.split(" "),
          resources: [resource],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
      // Resources the client may request; DCR used to link the default resource.
      oauthclientresources: {
        create: { id: crypto.randomUUID(), resourceId: resource, createdAt: new Date() },
      },
    },
  });

  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const query = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope,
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
