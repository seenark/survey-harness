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
import { IMAGE_MAX_BYTES } from "@coforms/engine";
import { Elysia, NotFoundError, ParseError, ValidationError } from "elysia";

import { cleanText, hasBrokenText, isTooDeep } from "./clean-text";
import { IMAGE_TOO_LARGE } from "./domain/branding";
import { formRoutes } from "./routes/forms";
import { brandingRoutes } from "./routes/branding";
import { clientsRoutes } from "./routes/clients";
import { publicRoutes } from "./routes/public";
import { publishRoutes } from "./routes/publish";
import { meRoutes } from "./routes/me";
import { responsesRoutes } from "./routes/responses";
import { tryRoutes } from "./routes/try";
import { handleMcpRequest } from "./mcp/server";
import { createMcpLimits } from "./rate-limit";
import { NoWorkspaceError, createSessionUser, createSessionWorkspace } from "./session";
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

/** Largest request body of every route but the image uploads; files go straight to object storage. */
export const MAX_REQUEST_BODY_BYTES = 3 * 1024 * 1024;
/** An image at its limit plus the multipart framing and alt text; deploy/Caddyfile says the same. */
export const MAX_IMAGE_BODY_BYTES = IMAGE_MAX_BYTES + 64 * 1024;
const IMAGE_UPLOAD_PATH = /^\/api\/forms\/[^/]+\/(logo|images)$/;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** State-changing /api routes that are not cookie-authenticated admin actions. */
const CSRF_EXEMPT = [`${AUTH_BASE_PATH}/`, "/api/public/"];

export function createApp({ db, auth, storage, baseUrl: rawBaseUrl }: AppDeps) {
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  const env = { BETTER_AUTH_URL: baseUrl };
  const mcpLimits = createMcpLimits();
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

  const sessionUser = createSessionUser(auth);
  const sessionWorkspace = createSessionWorkspace(db, sessionUser);
  const appOrigin = new URL(baseUrl).origin;

  return (
    // Bun has one limit per server, so it is the larger one and onRequest holds the rest to theirs.
    new Elysia({ serve: { maxRequestBodySize: MAX_IMAGE_BODY_BYTES } })
      .onError(({ code, error }) => {
        if (error instanceof NoWorkspaceError) {
          return Response.json(
            { error: "This account cannot build Forms yet", code: "no_workspace" },
            { status: 403 },
          );
        }
        // Elysia's own answers (bad input, unknown address, status()) pass through.
        if (typeof code === "number") return;
        if (code === "VALIDATION" || code === "PARSE" || code === "NOT_FOUND") return;
        if (code === "INVALID_COOKIE_SIGNATURE" || code === "INVALID_FILE_TYPE") return;
        // A failed query or header transform wraps the ValidationError.
        if ("error" in error && error.error instanceof ValidationError) return;
        console.error("request failed", error);
        return Response.json({ error: "Internal server error" }, { status: 500 });
      })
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
      .onRequest(async ({ request }) => {
        if (!request.body) return;
        const isImage =
          request.method === "POST" && IMAGE_UPLOAD_PATH.test(new URL(request.url).pathname);
        const declared = request.headers.get("content-length");
        // A chunked body declares no length, so it is measured on a copy.
        const size =
          declared === null ? (await request.clone().arrayBuffer()).byteLength : Number(declared);
        if (size <= (isImage ? MAX_IMAGE_BODY_BYTES : MAX_REQUEST_BODY_BYTES)) return;
        // Unread, the rest of the body would be taken for the connection's next request. Bun's own
        // limit bounds what is read here.
        if (declared !== null) await request.arrayBuffer();
        const { message, ...refusal } = IMAGE_TOO_LARGE;
        return Response.json(
          isImage ? { error: message, ...refusal } : { error: "Request body is too large" },
          { status: 413 },
        );
      })
      // Elysia throws on a path that is not valid percent-encoded UTF-8.
      .onRequest(({ request }) => {
        try {
          decodeURIComponent(new URL(request.url).pathname);
        } catch {
          return Response.json({ error: "Not found" }, { status: 404 });
        }
      })
      // `parse: "none"`: Better Auth and MCP read the request stream themselves.
      .all(
        `${AUTH_BASE_PATH}/*`,
        async ({ request, status }) => {
          if (["POST", "GET"].includes(request.method)) {
            return auth.handler(request);
          }
          return status(405);
        },
        { parse: "none" },
      )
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
      .all(MCP_PATH, ({ request }) => handleMcpRequest(request, mcpDeps, mcpLimits), {
        parse: "none",
      })
      // Applies to the routes below.
      .onTransform((context) => {
        if (Object.values(context.params ?? {}).some(hasBrokenText)) throw new NotFoundError();
        if (isTooDeep(context.body)) throw new ParseError();
        context.body = cleanText(context.body);
      })
      // Any signed-in user; `workspace` is null for a Member who may not build Forms.
      .get("/api/me", async ({ request, status }) => {
        const user = await sessionUser(request);
        if (!user) return status(401, { error: "Unauthorized" });
        const { id, name, email, image } = user;
        const workspace = await db.workspace.findUnique({
          where: { ownerId: id },
          select: { id: true, name: true },
        });
        return { user: { id, name, email, image: image ?? null }, workspace };
      })
      .use(meRoutes({ db, storage, sessionUser }))
      .use(formRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .use(publishRoutes({ db, auth, baseUrl, storage, sessionWorkspace }))
      .use(responsesRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .use(publicRoutes({ db, storage, sessionUser }))
      .use(tryRoutes({ db, auth, baseUrl, sessionWorkspace }))
      .use(brandingRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .use(clientsRoutes({ db, auth, baseUrl, sessionWorkspace, storage }))
      .get("/", () => "OK")
  );
}

export type App = ReturnType<typeof createApp>;
