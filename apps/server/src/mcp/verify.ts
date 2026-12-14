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
    // One indexed lookup doubles as the revocation check: the user must still have a consent or a
    // live refresh token for this client, so revoking takes effect on already-issued JWTs.
    const [workspace, client] = await Promise.all([
      db.workspace.findUnique({ where: { ownerId: user.id } }),
      db.oauthClient.findFirst({
        where: {
          clientId,
          OR: [
            { oauthconsents: { some: { userId: user.id } } },
            {
              oauthrefreshtokens: {
                some: { userId: user.id, revoked: null, expiresAt: { gt: new Date() } },
              },
            },
          ],
        },
        select: { name: true },
      }),
    ]);
    if (!workspace) {
      throw new APIError("FORBIDDEN", {
        error: "access_denied",
        error_description: "This account cannot build Forms yet",
      });
    }
    if (!client) {
      throw new APIError("UNAUTHORIZED", {
        error: "invalid_token",
        error_description: "access for this client was revoked",
      });
    }
    publishClientUsed(workspace.id, clientId);
    return {
      ok: true,
      token: request.headers.get("authorization")!.replace(/^Bearer\s+/i, ""),
      scopes: typeof payload.scope === "string" ? payload.scope.split(" ") : [],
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
