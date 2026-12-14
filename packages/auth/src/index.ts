import type { Database } from "@coforms/db";
import { getOrCreateWorkspace } from "@coforms/db/workspace";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { jwt } from "better-auth/plugins";

/** Where Better Auth mounts its routes; also the OAuth issuer path. */
export const AUTH_BASE_PATH = "/api/auth";
/** Path of the MCP endpoint, the OAuth protected resource. */
export const MCP_PATH = "/mcp";
/** Scopes of the MCP resource, advertised in protected resource metadata. */
export const OAUTH_SCOPES = ["forms:read", "forms:write"] as const;
/** `openid` stays internal so OIDC userinfo works; it is not an MCP scope. */
const PROVIDER_SCOPES = ["openid", ...OAUTH_SCOPES];

const origin = (url: string) => url.replace(/\/+$/, "");
/** OAuth issuer: the Better Auth base URL. */
export const issuerOf = (env: Pick<AuthConfig, "BETTER_AUTH_URL">) =>
  `${origin(env.BETTER_AUTH_URL)}${AUTH_BASE_PATH}`;
/** The MCP resource identifier: access tokens for MCP carry it as `aud`. */
export const mcpResourceOf = (env: Pick<AuthConfig, "BETTER_AUTH_URL">) =>
  `${origin(env.BETTER_AUTH_URL)}${MCP_PATH}`;

export type AuthConfig = {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
  CORS_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Comma-separated emails that get a workspace to build Forms; empty or unset gives everyone one. Anyone can sign up as a Member. */
  ALLOWED_EMAILS?: string;
};

/** Parses the ALLOWED_EMAILS list into lowercase addresses. */
export const parseAllowedEmails = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

export function createAuth(
  env: AuthConfig,
  database: Database,
  desktopOrigins: readonly string[] = [],
  /** Test seam: replaces the SSRF-safe Node fetcher so tests can serve metadata locally. */
  fetchMetadata: typeof fetchClientMetadataResource = fetchClientMetadataResource,
) {
  const allowedEmails = parseAllowedEmails(env.ALLOWED_EMAILS);
  const mayBuild = (email: string) =>
    allowedEmails.length === 0 || allowedEmails.includes(email.toLowerCase());
  return betterAuth({
    database: prismaAdapter(database, {
      provider: "postgresql",
    }),
    trustedOrigins: [env.CORS_ORIGIN, ...desktopOrigins],
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    rateLimit: { enabled: true },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    advanced: {
      cookiePrefix: "coforms",
      // Behind Cloudflare, cf-connecting-ip is set by the edge; Caddy forwards it untouched.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"] },
      defaultCookieAttributes: {
        sameSite: "lax",
        secure: env.BETTER_AUTH_URL.startsWith("https://"),
        httpOnly: true,
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            if (mayBuild(user.email)) await getOrCreateWorkspace(database, user.id);
          },
        },
      },
      session: {
        create: {
          // An allowlisted user who signed up before being invited gets their workspace on sign-in.
          after: async (session) => {
            const user = await database.user.findUnique({
              where: { id: session.userId },
              select: { email: true },
            });
            if (user && mayBuild(user.email)) await getOrCreateWorkspace(database, session.userId);
          },
        },
      },
    },
    hooks: {
      // MCP is for Form builders: refuse OAuth consent to a user without a workspace.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/oauth2/authorize" && ctx.path !== "/oauth2/consent") return;
        const session = await getSessionFromCtx(ctx);
        if (!session) return;
        const workspace = await database.workspace.findUnique({
          where: { ownerId: session.user.id },
          select: { id: true },
        });
        if (!workspace) {
          throw new APIError("FORBIDDEN", {
            error: "access_denied",
            error_description: "This account cannot connect an AI client to build Forms",
            code: "no_workspace",
          });
        }
      }),
    },
    // The JWT plugin signs OAuth access tokens. Its session-JWT paths stay closed (see the
    // OAuth Provider Mode section of the Better Auth JWT docs).
    disabledPaths: ["/token"],
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      oauthProvider({
        loginPage: "/login",
        consentPage: "/oauth/consent",
        scopes: PROVIDER_SCOPES,
        // Clients identify themselves with a Client ID Metadata Document URL (ADR 0006); no registration.
        allowDynamicClientRegistration: false,
        allowUnauthenticatedClientRegistration: false,
        clientRegistrationDefaultResources: [mcpResourceOf(env)],
        resources: [{ identifier: mcpResourceOf(env), allowedScopes: PROVIDER_SCOPES }],
        // Config is the source of truth; rows seeded with the old scopes must not linger.
        resourceSeedMode: "overwrite",
        // Clients exist only as CIMD rows (ADR 0006). Refuse the create/update/rotate/delete
        // endpoints for every user; CIMD persistence and /oauth2/public-client skip this hook.
        clientPrivileges: () => false,
      }),
      cimd({ metadataProfile: "mcp-2026-07-28", fetchClientMetadataResource: fetchMetadata }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
