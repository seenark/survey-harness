import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";

import type { McpDeps, Principal } from "./context";
import { SERVER_INSTRUCTIONS, TOOLS, type ToolDefinition } from "./definitions";
import { runTool } from "./handlers";
import { authenticateMcpRequest } from "./verify";

/** `forms:write` includes everything `forms:read` allows. */
const allows = (scopes: readonly string[], tool: ToolDefinition) =>
  scopes.includes("forms:write") || (tool.scope === "forms:read" && scopes.includes("forms:read"));

type Served = { token: string; principal: Principal; scopes: string[] };

const toolCalls = (body: unknown): string[] =>
  (Array.isArray(body) ? body : [body]).flatMap((m) =>
    m?.method === "tools/call" && typeof m.params?.name === "string" ? [m.params.name] : [],
  );

/** Serves one verified request: registers only the tools the scopes allow, then runs the SDK handler. */
export async function serveMcp(request: Request, deps: McpDeps, auth: Served): Promise<Response> {
  const { principal, token } = auth;
  const { scopes } = auth;
  const parsedBody =
    request.method === "POST" ? await request.json().catch(() => undefined) : undefined;

  // Write tools are not registered for read-only tokens, so the SDK cannot challenge a call to one.
  const denied = toolCalls(parsedBody).some((name) => {
    const tool = TOOLS.find((t) => t.name === name);
    return tool !== undefined && !allows(scopes, tool);
  });
  if (denied) {
    const metadata = `${deps.baseUrl}/.well-known/oauth-protected-resource/mcp`;
    return Response.json(
      { error: "insufficient_scope", error_description: "Insufficient scope" },
      {
        status: 403,
        headers: {
          "www-authenticate": `Bearer error="insufficient_scope", error_description="Insufficient scope", scope="forms:read forms:write", resource_metadata="${metadata}"`,
        },
      },
    );
  }

  const handler = createMcpHandler(() => {
    const server = new McpServer(
      { name: "coforms", version: "0.1.0" },
      { instructions: SERVER_INSTRUCTIONS },
    );
    const context = { db: deps.db, baseUrl: deps.baseUrl, storage: deps.storage, p: principal };
    for (const tool of TOOLS) {
      if (!allows(scopes, tool)) continue;
      const { name, scope: _scope, ...config } = tool;
      server.registerTool(name, config, (args) => runTool(name, args, context));
    }
    return server;
  });
  return handler.fetch(request, {
    parsedBody,
    authInfo: { token, clientId: principal.clientId, scopes, extra: principal },
  });
}

/** Stateless streamable-HTTP MCP endpoint: verify the bearer token, then serve per its scopes. */
export async function handleMcpRequest(request: Request, deps: McpDeps): Promise<Response> {
  const authed = await authenticateMcpRequest(request, deps);
  if (!authed.ok) return authed.response;
  return serveMcp(request, deps, authed);
}
