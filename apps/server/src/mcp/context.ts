import type { Auth } from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { Actor } from "../domain/forms";
import type { Storage } from "../storage";

export type McpDeps = {
  db: Database;
  auth: Auth;
  /** Public origin, e.g. `https://forms.example.com`; used for preview links and OAuth metadata. */
  baseUrl: string;
  /** Object storage (logos). */
  storage: Storage;
};

/** What a verified bearer token resolves to. */
export type Principal = {
  userId: string;
  workspaceId: string;
  clientId: string;
  clientLabel: string;
};

/** A group of tools (authoring, testing, lifecycle, feedback, branding) registered on one server. */
export type ToolModule = (server: McpServer, deps: McpDeps) => void;

export function principalOf(authInfo: AuthInfo | undefined): Principal {
  const extra = authInfo?.extra as Partial<Principal> | undefined;
  if (!extra?.userId || !extra.workspaceId || !extra.clientId || !extra.clientLabel) {
    // The route verifies the token before any tool runs, so this is a wiring bug.
    throw new Error("MCP tool called without an authenticated principal");
  }
  return extra as Principal;
}

export const actorOf = (p: Principal): Actor => ({
  kind: "ai",
  clientId: p.clientId,
  label: p.clientLabel,
});
