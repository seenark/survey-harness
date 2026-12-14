import {
  AUTH_BASE_PATH,
  MCP_PATH,
  OAUTH_SCOPES,
  issuerOf,
  mcpResourceOf,
  type Auth,
} from "@coforms/auth";
import type { Database } from "@coforms/db";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { Elysia } from "elysia";

import { previewRoutes } from "./routes/preview";
import { brandingRoutes } from "./routes/branding";
import { clientsRoutes } from "./routes/clients";
import { publicRoutes } from "./routes/public";
import { publishRoutes } from "./routes/publish";
import { responsesRoutes } from "./routes/responses";
import { tryRoutes } from "./routes/try";
import { handleMcpRequest } from "./mcp/server";
import { createMcpRateLimit } from "./rate-limit";
import { createSessionWorkspace } from "./session";
import { type Storage } from "./storage";

export type AppDeps = {
  db: Database;
  auth: Auth;
  /** Public origin the app is served from (BETTER_AUTH_URL). */
  baseUrl: string;
  /** Object storage for uploads and logos (RustFS). */
  storage: Storage;
};

const PUBLIC_CORS = { "Access-Control-Allow-Origin": "*" };

/** Largest request body the server accepts; uploads go straight to object storage. */
export const MAX_REQUEST_BODY_BYTES = 3 * 1024 * 1024;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** State-changing /api routes that are not cookie-authenticated admin actions. */
const CSRF_EXEMPT = [`${AUTH_BASE_PATH}/`, "/api/public/"];

export function createApp({ db, auth, storage, baseUrl: rawBaseUrl }: AppDeps) {
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const env = { BETTER_AUTH_URL: baseUrl };
  const limitMcp = createMcpRateLimit();
  const mcpDeps = { db, auth, baseUrl, storage };
  const authServerMetadata = oauthProviderAuthServerMetadata(auth, { headers: PUBLIC_CORS });
  const openIdMetadata = oauthProviderOpenIdConfigMetadata(auth, { headers: PUBLIC_CORS });
  // RFC 9728 protected resource metadata for the MCP endpoint.
  const protectedResourceMetadata = () =>
    Response.json(
      {
        resource: mcpResourceOf(env),
        authorization_servers: [issuerOf(env)],
        bearer_methods_supported: ["header"],
        scopes_supported: [...OAUTH_SCOPES],
        resource_name: "coforms MCP",
      },
      { headers: PUBLIC_CORS },
    );

  const sessionWorkspace = createSessionWorkspace(db, auth);
  const appOrigin = new URL(baseUrl).origin;

  return (
    new Elysia({ serve: { maxRequestBodySize: MAX_REQUEST_BODY_BYTES } })
      // CSRF: cookie-authenticated mutations must come from the app's own origin. Better Auth
      // checks its own routes; /api/public is anonymous and called cross-origin by design.
      .onRequest(({ request }) => {
        if (SAFE_METHODS.has(request.method)) return;
        const { pathname } = new URL(request.url);
        if (!pathname.startsWith("/api/")) return;
        if (CSRF_EXEMPT.some((prefix) => pathname.startsWith(prefix))) return;
        if (request.headers.get("origin") !== appOrigin) {
          return Response.json({ error: "Forbidden: cross-origin request" }, { status: 403 });
        }
      })
      .all(`${AUTH_BASE_PATH}/*`, async ({ request, status }) => {
        if (["POST", "GET"].includes(request.method)) {
          return auth.handler(request);
        }
        return status(405);
      })
      // OAuth discovery. RFC 8414 inserts the issuer path after the well-known prefix.
      .get("/.well-known/oauth-authorization-server", ({ request }) => authServerMetadata(request))
      .get(`/.well-known/oauth-authorization-server${AUTH_BASE_PATH}`, ({ request }) =>
        authServerMetadata(request),
      )
      .get("/.well-known/openid-configuration", ({ request }) => openIdMetadata(request))
      .get(`/.well-known/openid-configuration${AUTH_BASE_PATH}`, ({ request }) =>
        openIdMetadata(request),
      )
      .get("/.well-known/oauth-protected-resource", protectedResourceMetadata)
      .get(`/.well-known/oauth-protected-resource${MCP_PATH}`, protectedResourceMetadata)
      .all(MCP_PATH, ({ request }) => limitMcp(request) ?? handleMcpRequest(request, mcpDeps))
      .get("/api/me", async ({ request, status }) => {
        const current = await sessionWorkspace(request);
        if (!current) return status(401, { error: "Unauthorized" });
        const { id, name, email, image } = current.user;
        return {
          user: { id, name, email, image: image ?? null },
          workspace: { id: current.workspace.id, name: current.workspace.name },
        };
      })
      .use(previewRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .use(publishRoutes({ db, auth, baseUrl, storage, sessionWorkspace }))
      .use(responsesRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .use(publicRoutes({ db, storage }))
      .use(tryRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .use(brandingRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .use(clientsRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .get("/", () => "OK")
  );
}

export type App = ReturnType<typeof createApp>;
