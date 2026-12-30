import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";

import { cleanText, isTooDeep } from "../clean-text";
import type { McpDeps, Principal } from "./context";
import { SERVER_INSTRUCTIONS, TOOLS, type ToolDefinition } from "./definitions";
import { runTool } from "./handlers";
import type { McpLimits } from "../rate-limit";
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
  const raw: unknown =
    request.method === "POST" ? await request.json().catch(() => undefined) : undefined;
  if (isTooDeep(raw)) {
    return Response.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Request is nested too deeply" },
      },
      { status: 400 },
    );
  }
  const parsedBody = cleanText(raw);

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

/** Stateless streamable-HTTP MCP endpoint: verify the bearer token, rate-limit by identity, then serve per its scopes. */
export async function handleMcpRequest(
  request: Request,
  deps: McpDeps,
  limits: McpLimits,
): Promise<Response> {
  const blocked = limits.beforeAuth(request);
  if (blocked) return blocked;
  const authed = await authenticateMcpRequest(request, deps);
  if (!authed.ok) {
    limits.failedAuth(request);
    return authed.response;
  }
  const over = limits.verified(authed.principal.userId, authed.principal.clientId);
  if (over) return over;
  return serveMcp(request, deps, authed);
}
