# MCP SDK v2 notes (verified against node_modules, @modelcontextprotocol/server 2.5.0)

Packages: `@modelcontextprotocol/server` 2.5.0 (+ `core` 2.5.0 as a dependency; v1 `@modelcontextprotocol/sdk` is a separate 1.x line). Node adapter: `@modelcontextprotocol/node` (`toNodeHandler(handler)`) for Express/`node:http`; Bun/Hono use `handler.fetch` directly. Zod 4 works as a Standard Schema; wrap inputs in `z.object({...})` (raw shapes are deprecated).

## Stateless streamable HTTP

```ts
import { McpServer, createMcpHandler, requireScopes } from "@modelcontextprotocol/server";
const handler = createMcpHandler((ctx /* {era:'legacy'|'modern', authInfo?, requestInfo?} */) => server, {
  legacy: "stateless", // default: 2025-era clients served statelessly, no sessions; GET/DELETE -> 405
  responseMode: "json" | "auto" | "sse", // default auto
});
const res = await handler.fetch(request, { authInfo, parsedBody? }); // web-standard; returns Response
```

- The factory runs once per HTTP request (fresh `McpServer` each time). Keep `ToolDefinition`/Zod schemas module-level and only call `registerTool` per request; the JSON Schema conversion is the per-instance cost.
- `handler.fetch` never verifies tokens. `authInfo` is pass-through; verify the bearer ourselves first (`requireBearerAuth({verifier, requiredScopes?, expectedResource, resourceMetadataUrl})(request)` returns `AuthInfo | Response`, 401/403 challenge built in; `verifier.verifyAccessToken(token)` must set `expiresAt` and `resource`).
- `AuthInfo`: `{ token, clientId, scopes: string[], expiresAt?, resource?: URL|string, resourceMetadataUrl?, extra? }`.
- Host/Origin checks are not built into `handler.fetch`: `hostHeaderValidationResponse`, `originValidationResponse` are exported.

## Registering tools

```ts
server.registerTool(name, {
  title, description,
  inputSchema: z.object({...}),          // Zod 4 object (StandardSchemaWithJSON)
  annotations: { readOnlyHint, destructiveHint, idempotentHint, openWorldHint, title? },
  scopeChallenge: requireScopes("forms:read", "forms:write"), // optional, see 403 below
  // outputSchema omitted: no structuredContent
}, async (args, ctx) => ({ content: [{ type: "text", text: JSON.stringify(x) }] }));
```

Server instructions: `new McpServer({ name, version }, { instructions })`; sent in the `initialize` result (2025 era). Confirmed in a probe.

Wire shape: `inputSchema` becomes `{"type":"object","$schema":"https://json-schema.org/draft/2020-12/schema","properties":…,"required":[…]}`; `z.looseObject` gives `additionalProperties:{}`. Unset hints stay unset on the wire, and the MCP defaults are destructive=true, openWorld=true, so definitions state all four.

## Per-request auth in handlers

- Tool callback `ctx.http?.authInfo` (the object passed to `handler.fetch`). The factory also gets `ctx.authInfo`.

## tools/list per scope

No list filter hook exists. Do it in the factory: read `ctx.authInfo.scopes` and register only the tools whose `scope` is granted. Probe confirmed the factory sees `authInfo` for both `tools/list` and `tools/call`. The list stays in fixed order since registration order is definition order.

## 403 insufficient_scope

`scopeChallenge: requireScopes("forms:read","forms:write")` on a write tool. If the token lacks any scope, `tools/call` returns HTTP 403 with
`WWW-Authenticate: Bearer error="insufficient_scope", error_description="Insufficient scope", scope="forms:read forms:write", resource_metadata="<authInfo.resourceMetadataUrl>"`
and body `{"error":"insufficient_scope",…}`. Verified on both eras. `resource_metadata` appears only when `authInfo.resourceMetadataUrl` is set (`requireBearerAuth` stamps it from its `resourceMetadataUrl` option). Since write tools are hidden from read-only `tools/list`, this fires for clients that call anyway.

## Protocol versions

- `SUPPORTED_PROTOCOL_VERSIONS` = 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07; `LATEST_PROTOCOL_VERSION` constant = "2025-11-25" (it is the legacy-era constant).
- The 2026-07-28 era is "modern": per-request envelope (`params._meta["io.modelcontextprotocol/protocolVersion"|"clientInfo"|"clientCapabilities"]`, headers `Mcp-Protocol-Version`, `Mcp-Method`, `Mcp-Name`), no `initialize`. Probe: `ctx.era === "modern"`, `tools/list` result carries `resultType`, `ttlMs`, `cacheScope`, `_meta.serverInfo`.
- A 2025-11-25 client (`initialize` with protocolVersion 2025-11-25) is answered with 2025-11-25 via the stateless legacy fallback. Verified. `legacy: "reject"` would drop them.
- Same factory serves both eras.

## Token measurement

`measure-tools.ts` drives the real handler (`tools/list` over the legacy path) and counts o200k tokens of each compact tool JSON as sent.
