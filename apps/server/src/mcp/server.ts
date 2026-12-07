import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import type { McpDeps } from "./context";
import { toolModules } from "./tools";
import { authenticateMcpRequest } from "./verify";

const INSTRUCTIONS = `This server builds survey Forms for the signed-in admin. You edit a Draft; only the admin publishes.
Workflow: (1) restate the admin's requirements as concrete test cases BEFORE building anything; (2) ask the admin what vague words mean ("low score", "recently", "expensive") and use their exact thresholds; (3) build with small tool calls and read the tree summary each tool returns; (4) give the admin the preview URL so they can watch.`;

/** Stateless streamable-HTTP MCP handler: one server + transport per request. */
export async function handleMcpRequest(request: Request, deps: McpDeps): Promise<Response> {
  const authed = await authenticateMcpRequest(request, deps);
  if (!authed.ok) return authed.response;

  const server = new McpServer(
    { name: "survey-harness", version: "0.1.0" },
    { instructions: INSTRUCTIONS },
  );
  for (const register of toolModules) register(server, deps);

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request, {
    authInfo: {
      token: authed.token,
      clientId: authed.principal.clientId,
      scopes: [],
      extra: authed.principal,
    },
  });
}
