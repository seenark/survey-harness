import { issuerOf, mcpResourceOf, type Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { APIError, isAPIError } from "better-auth/api";
import { requestToResourceInput, verifyAccessTokenRequest } from "better-auth/oauth2";

import { publishClientUsed } from "../events";
import type { Principal } from "./context";

export type McpAuthResult =
  | { ok: true; token: string; principal: Principal; scopes: string[] }
  | { ok: false; response: Response };

const jwksCacheKey = {};

/**
 * Verifies the bearer token on an MCP request (issued by our provider, audience = the MCP
 * resource) and resolves it to a user, their Workspace and the OAuth client holding the token.
 * Failures are 401 responses carrying a `WWW-Authenticate` challenge with `resource_metadata`.
 */
export async function authenticateMcpRequest(
  request: Request,
  deps: { db: Database; auth: Auth; baseUrl: string },
): Promise<McpAuthResult> {
  const { db, auth, baseUrl } = deps;
  const env = { BETTER_AUTH_URL: baseUrl };
  const resource = mcpResourceOf(env);
  // DPoP is not supported: tokens are plain bearer tokens, so the DPoP scheme is refused outright.
  if (/^DPoP\s/i.test(request.headers.get("authorization") ?? "")) {
    return {
      ok: false,
      response: Response.json(
        {
          error: "invalid_token",
          error_description: "The DPoP scheme is not supported; use Bearer",
        },
        {
          status: 401,
          headers: {
            "www-authenticate": `Bearer error="invalid_token", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/mcp"`,
          },
        },
      ),
    };
  }
  try {
    const payload = await verifyAccessTokenRequest(requestToResourceInput(request), {
      verifyOptions: {
        issuer: issuerOf(env),
        audience: resource,
        typ: "at+jwt",
        requiredClaims: ["azp"],
      },
      jwksFetch: () => auth.api.getJwks(),
      jwksCacheKey,
    });
    const user = payload.sub
      ? await db.user.findUnique({ where: { id: payload.sub }, select: { id: true } })
      : null;
    if (!user) {
      throw new APIError("UNAUTHORIZED", {
        error: "invalid_token",
        error_description: "token subject is not a known user",
      });
    }
    const clientId = payload.azp as string;
    // Revocation check: the user must still hold a consent or live refresh token for this client,
    // and the token must not predate that grant (revoking deletes the grant, so a re-consent is a
    // new row) nor exceed its scopes. Otherwise an old token would revive when the user re-consents.
    const tokenScopes = typeof payload.scope === "string" ? payload.scope.split(" ") : [];
    const issuedAt = typeof payload.iat === "number" ? payload.iat : 0;
    const within = (granted: string[]) => tokenScopes.every((sc) => granted.includes(sc));
    const [workspace, client] = await Promise.all([
      db.workspace.findUnique({ where: { ownerId: user.id } }),
      db.oauthClient.findFirst({
        where: { clientId },
        select: {
          name: true,
          oauthconsents: { where: { userId: user.id }, select: { scopes: true, createdAt: true } },
          oauthrefreshtokens: {
            where: { userId: user.id, revoked: null, expiresAt: { gt: new Date() } },
            select: { scopes: true },
          },
        },
      }),
    ]);
    if (!workspace) {
      throw new APIError("FORBIDDEN", {
        error: "access_denied",
        error_description: "This account cannot build Forms yet",
      });
    }
    const granted =
      client !== null &&
      (client.oauthconsents.some(
        // JWT iat has second precision, so compare against the consent's second.
        (c) => within(c.scopes) && issuedAt >= Math.floor(c.createdAt.getTime() / 1000),
      ) ||
        client.oauthrefreshtokens.some((r) => within(r.scopes)));
    if (!client || !granted) {
      throw new APIError("UNAUTHORIZED", {
        error: "invalid_token",
        error_description: "access for this client was revoked",
      });
    }
    publishClientUsed(workspace.id, clientId);
    return {
      ok: true,
      token: request.headers.get("authorization")!.replace(/^Bearer\s+/i, ""),
      scopes: tokenScopes,
      principal: {
        userId: user.id,
        workspaceId: workspace.id,
        clientId,
        clientLabel: client.name ?? clientId,
      },
    };
  } catch (error) {
    if (!isAPIError(error)) throw error;
    const challenge = createResourceServerChallenge(error, resource, { request });
    return {
      ok: false,
      response: Response.json(error.body ?? { error: "unauthorized" }, {
        status: error.statusCode,
        headers: challenge?.headers,
      }),
    };
  }
}
