# MCP clients register only through Client ID Metadata Documents

The MCP specification of 2026-07-28 prefers Client ID Metadata Documents (CIMD) and deprecates Dynamic Client Registration (DCR). We support CIMD only, through `@better-auth/cimd`, and keep DCR off. Open DCR let anyone create unlimited client records without signing in, and a second registration path is more to secure and test.

## Consequences

- Claude, ChatGPT, VS Code/Copilot, MCP Inspector, Codex and Zed connect. Cursor, Windsurf and Gemini CLI did not support CIMD as of December 2026 and cannot connect; the connection guide says so.
- The authorization server metadata must advertise `client_id_metadata_document_supported`, `none` among the token endpoint auth methods, and RFC 9207 `iss`, or clients fall back to DCR and fail.
- Turning DCR back on (authenticated only) is the way to support a client that never adopts CIMD.
