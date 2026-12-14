// Token report for the v2 tool list: o200k tokens of each tool exactly as the SDK sends it in tools/list.
// Run from a dir where @modelcontextprotocol/server, js-tiktoken and zod resolve:  bun measure-tools.ts [--json]
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { getEncoding } from "js-tiktoken";
import { SERVER_INSTRUCTIONS, TOOL_DEFINITIONS } from "./definitions";

const handler = createMcpHandler(() => {
  const server = new McpServer(
    { name: "coforms", version: "0" },
    { instructions: SERVER_INSTRUCTIONS },
  );
  for (const t of TOOL_DEFINITIONS) {
    const { name, scope: _scope, ...config } = t;
    server.registerTool(name, config, async () => ({ content: [] }));
  }
  return server;
});

const res = await handler.fetch(
  new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }),
);
const body = await res.text();
const data = body.startsWith("event:")
  ? body
      .split("\n")
      .find((l) => l.startsWith("data:"))!
      .slice(5)
  : body;
const tools: { name: string }[] = JSON.parse(data).result.tools;

const enc = getEncoding("o200k_base");
const count = (v: unknown) => enc.encode(JSON.stringify(v)).length;
const rows = tools.map((t) => ({ name: t.name, tokens: count(t) }));
const total = rows.reduce((n, r) => n + r.tokens, 0);
const instructions = enc.encode(SERVER_INSTRUCTIONS).length;

if (process.argv.includes("--json"))
  console.log(JSON.stringify({ rows, total, instructions, listAll: count(tools) }));
else {
  for (const r of rows) console.log(r.name.padEnd(18), String(r.tokens).padStart(5));
  console.log(
    "TOTAL".padEnd(18),
    String(total).padStart(5),
    "(tools/list entries, compact JSON, o200k)",
  );
  console.log("instructions".padEnd(18), String(instructions).padStart(5));
}
