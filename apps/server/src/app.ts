import {
  AUTH_BASE_PATH,
  MCP_PATH,
  OAUTH_SCOPES,
  issuerOf,
  mcpResourceOf,
  type Auth,
} from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { Elysia } from "elysia";

import { previewRoutes } from "./routes/preview";
import { publicRoutes } from "./routes/public";
import { publishRoutes } from "./routes/publish";
import { handleMcpRequest } from "./mcp/server";
import { createSessionWorkspace } from "./session";

export type AppDeps = {
  db: Database;
  auth: Auth;
  /** Public origin the app is served from (BETTER_AUTH_URL). */
  baseUrl: string;
};

const PUBLIC_CORS = { "Access-Control-Allow-Origin": "*" };

export function createApp({ db, auth, baseUrl: rawBaseUrl }: AppDeps) {
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const env = { BETTER_AUTH_URL: baseUrl };
  const mcpDeps = { db, auth, baseUrl };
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
        resource_name: "survey-harness MCP",
      },
      { headers: PUBLIC_CORS },
    );

  const sessionWorkspace = createSessionWorkspace(db, auth);

  return (
    new Elysia()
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
      .all(MCP_PATH, ({ request }) => handleMcpRequest(request, mcpDeps))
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
      .use(publishRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .use(publicRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .get("/", () => "OK")
  );
}

export type App = ReturnType<typeof createApp>;
