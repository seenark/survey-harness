import type { Database } from "@coforms/db";
import { getOrCreateWorkspace } from "@coforms/db/workspace";
import { oauthProvider } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { jwt } from "better-auth/plugins";

/** Where Better Auth mounts its routes; also the OAuth issuer path. */
export const AUTH_BASE_PATH = "/api/auth";
/** Path of the MCP endpoint, the OAuth protected resource. */
export const MCP_PATH = "/mcp";
/** Scopes the provider hands out; the MCP endpoint needs only a valid token for its resource. */
export const OAUTH_SCOPES = ["openid", "profile", "email", "offline_access"] as const;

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
  /** Comma-separated sign-up allowlist; empty or unset lets anyone sign up. */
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
) {
  const allowedEmails = parseAllowedEmails(env.ALLOWED_EMAILS);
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
          before: async (user) => {
            if (allowedEmails.length > 0 && !allowedEmails.includes(user.email.toLowerCase())) {
              throw new APIError("FORBIDDEN", {
                message: "This email address is not allowed to sign up.",
              });
            }
          },
          after: async (user) => {
            await getOrCreateWorkspace(database, user.id);
          },
        },
      },
    },
    // The JWT plugin signs OAuth access tokens. Its session-JWT paths stay closed (see the
    // OAuth Provider Mode section of the Better Auth JWT docs).
    disabledPaths: ["/token"],
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      oauthProvider({
        loginPage: "/login",
        consentPage: "/oauth/consent",
        scopes: [...OAUTH_SCOPES],
        // MCP clients register themselves (RFC 7591) before any user is signed in.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        clientRegistrationDefaultScopes: [...OAUTH_SCOPES],
        resources: [{ identifier: mcpResourceOf(env), allowedScopes: [...OAUTH_SCOPES] }],
        clientRegistrationDefaultResources: [mcpResourceOf(env)],
        // Local dev and homelab http origins; production is https.
        allowInsecureRedirectUri: (url) => url.hostname === "localhost",
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type Session = Auth["$Infer"]["Session"];
