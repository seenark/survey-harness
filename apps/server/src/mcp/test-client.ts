// Minimal JSON-RPC client for tests: drives /mcp through the in-process app, as a real MCP client would.
type App = { handle: (request: Request) => Promise<Response> | Response };

export type ToolReply = { isError: boolean; text: string; data: Record<string, any> };

/** The SDK answers with plain JSON or a one-event SSE stream; both carry one JSON-RPC message. */
async function rpcBody(res: Response) {
  const body = await res.text();
  const json = body.startsWith("event:")
    ? body
        .split("\n")
        .find((l) => l.startsWith("data:"))!
        .slice(5)
    : body;
  return JSON.parse(json);
}

export function mcpClient(
  app: App,
  baseUrl: string,
  token: string,
  protocolVersion = "2025-11-25",
) {
  let id = 0;
  const post = (method: string, params: unknown = {}) =>
    app.handle(
      new Request(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      }),
    );
  return {
    post,
    initialize: async () =>
      (await rpcBody(
        await post("initialize", {
          protocolVersion,
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        }),
      )) as { result: { protocolVersion: string; instructions?: string } },
    listTools: async () =>
      ((await rpcBody(await post("tools/list"))) as { result: { tools: any[] } }).result.tools,
    call: async (name: string, args: Record<string, unknown> = {}): Promise<ToolReply> => {
      const res = await post("tools/call", { name, arguments: args });
      const body = (await rpcBody(res)) as {
        result: { isError?: boolean; content: { text: string }[] };
      };
      const text = body.result.content[0]!.text;
      let data: Record<string, any> = {};
      try {
        data = JSON.parse(text);
      } catch {}
      return { isError: body.result.isError === true, text, data };
    },
  };
}
