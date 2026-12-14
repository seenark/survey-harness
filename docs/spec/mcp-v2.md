# Spec: MCP surface v2

## Problem Statement

The admin builds Forms by chatting with their own AI client through our MCP server. The server works, but it costs the admin's AI too much and guides it too little.

- **Large context.** Connecting loads 23 tool definitions of about 7,500 tokens before the AI does anything. One tool alone is about 2,900 tokens, because it embeds every question type's schema.
- **Many calls and large results.** Building a 900-item Form takes one call per question. Results are pretty-printed JSON, and reading a Form returns the whole document.
- **Guidance copied, not shared.** Descriptions repeat the same workflow advice. Apart from one schema dump of about 5,500 tokens, the AI has no guide to how a good coforms Form is built, which patterns to use, or which features the admin might want.
- **Weak access control.**
  - There is no read/write scope split.
  - The consent page never says the AI can edit and delete Forms.
  - Nothing limits request rates.
  - Anyone can register an OAuth client without signing in.
- **Outdated protocol and SDK.** The server runs the legacy v1 SDK and protocol 2025-11-25, while the current specification is 2026-07-28. That version removes sessions and the initialize handshake, deprecates Dynamic Client Registration, and prefers Client ID Metadata Documents.
- **Nothing to start from.** The AI cannot list the admin's Forms, so it cannot pick up earlier work.

## Solution

A new MCP surface of 12 tools designed around what admins do, built on the official SDK v2 and the 2026-07-28 specification, cut over in one step (there are no users to keep).

- Definitions total at most about 5,000 tokens.
- One `edit_form` call applies a whole batch of edits as one Revision.
- Outputs are compact and carry only what changed.
- A `read_skill` tool serves built-in Skills: how the Form is described, how to work, and common Form patterns. The server instructions tell the AI to read the fitting Skills before planning.
- Images the admin only has locally reach the Form through an upload link.
- Access uses `forms:read` and `forms:write` scopes, Client ID Metadata Documents only (ADR 0006), and rate limits.

The work runs in four gated phases:

1. Approve the tool table.
2. Build the tools.
3. Add OAuth and scopes, then a security review.
4. Testing, MCP Inspector, the token report and the connection README.

## User Stories

### Connecting

1. As an admin, I want to connect Claude, ChatGPT or VS Code/Copilot with one URL and a browser sign-in, so that setup takes a minute.
2. As an admin, I want the consent page to tell me in Thai that the client can read, create, edit and delete my Forms but can never publish, so that I decide knowingly.
3. As an admin, I want to grant read-only access if I choose, so that a client I trust less can only look.
4. As an admin, I want a read-only client asking to edit to be sent back to consent for more access, so that I approve the upgrade myself.
5. As an admin, I want the การเชื่อมต่อ page to say plainly which clients are not supported (Cursor, Windsurf, Gemini CLI), so that I do not waste time trying them.
6. As an admin, I want revoking a client to stop it at once, so that a lost laptop cannot keep editing.
7. As the operator, I want client registration to happen only through published client metadata documents, so that nobody can flood the server with fake clients.
8. As the operator, I want each token limited to a sensible request rate, so that a looping AI cannot overload the home lab.

### Starting and finding work

9. As an admin, I want my AI to list the Forms in my workspace with their state, so that it can continue a Form I started yesterday.
10. As an admin, I want my AI to create a Form and give me the design page link at once, so that I can watch it being built.
11. As an admin, I want my AI to read a compact outline of a Form, with full detail only for the items it asks about, so that reading a large Form does not exhaust its context.

### Guidance (Skills)

12. As an admin, I want my AI to read coforms' guides before planning a Form, so that it builds the way coforms works best.
13. As an admin, I want my AI to find the guides that fit my request by describing it, so that it does not read everything.
14. As an admin, I want my AI guided to write Test cases from my words before building, so that misunderstandings surface early.
15. As an admin, I want my AI guided to ask me what vague words mean, so that Conditions match my intent.
16. As an admin, I want my AI to know common Form patterns: "other, please specify", evidence per option, "known or unknown number", Likert scales with a matrix, Thai postcode and phone formats, satisfaction surveys, registrations and organisation assessments, so that it builds them correctly the first time.
17. As an admin, I want my AI guided to build a large Form in batches, so that a 900-item Form is built in tens of calls, not hundreds.
18. As an admin, I want my AI to ask me once, before requesting a publish, about features I have not used, such as a cover or pages, so that I learn what is possible without being nagged.
19. As an admin, I want what I ask to override a guide, so that my AI does what I say even when a guide differs.

### Editing

20. As an admin, I want my AI to apply many edits in one step that either all succeed or none do, so that a half-applied edit never leaves the Form broken.
21. As an admin, I want each such step recorded as one Revision, so that history reads as steps, not hundreds of lines.
22. As an admin, I want an edit that fails to tell my AI which edit failed and how to fix it, so that it repairs it in one try.
23. As an admin, I want my AI to add, change, move and delete questions, Groups, Text blocks, images and rows, so that I can reshape the Form by talking.
24. As an admin, I want my AI to set Conditions and Validation rules, so that logic and checks are built by talking.
25. As an admin, I want my AI to set the title, layout, theme, logo, cover and the welcome and ending cards, so that the Form looks right.
26. As an admin, I want my AI to add an image from a link, so that I can say "use the logo on our website".
27. As an admin, I want my AI to give me an upload link when I have only a file, so that I can upload it and my AI can use it straight after.
28. As an admin, I want my AI to see text edits I made by hand, so that it never overwrites them unknowingly.

### Checking and testing

29. As an admin, I want my AI to simulate answers and see what is shown, required and failing, so that it checks behaviour without a browser.
30. As an admin, I want my AI to add, change, delete and run Test cases in one call, so that testing is cheap.
31. As an admin, I want my AI to check readiness (Issues, blockers, Test results, uncovered Conditions, suggestions) in one call with a compact result, so that it knows what is left.
32. As an admin, I want my AI to read my comments and "ตรงนี้ผิด" notes and mark them resolved with a note, so that the canvas and the chat work together.
33. As an admin, I want my AI to revert the Draft to a Revision when I ask, flagged as destructive, so that my client asks me before it runs.
34. As an admin, I want my AI to request a publish that I confirm on the page, so that only I can publish.

### Cost and quality

35. As an admin, I want tool definitions to stay small, so that my AI has room for my Form.
36. As an admin, I want write results to show only what changed and the readiness counts, so that each edit costs little.
37. As an admin, I want lists paged with small defaults, so that results stay short.
38. As an admin, I want read-only tools marked read-only and destructive tools marked destructive, so that my client can skip or ask for confirmation correctly.
39. As the operator, I want a measured report of the definitions' token size in the repository, so that growth is visible in review.

## Implementation Decisions

### Protocol and SDK

- Move to the official TypeScript SDK v2 (`@modelcontextprotocol/server`), targeting specification 2026-07-28. Keep serving clients that speak 2025-11-25 as far as the SDK supports it.
- Stateless streamable HTTP on the existing `/mcp` path. Tool registration is built once at start-up, not per request, and the tool list order is fixed so client prompt caches hit.
- Results are compact JSON text (`content`) with no pretty printing. There is no `outputSchema` or `structuredContent`; both add tokens without a client benefit today.
- Tool descriptions and Skills are in English (ADR 0003). Thai stays in the web app.

### Tools (phase 1 table, for approval before building)

Token estimates are the target per definition (name, description, input schema), measured with the o200k tokenizer. The total target is at most 5,000 tokens.

| Tool              | Use it to                          | Input                                                                       | Output                                                                                                                                 | Scope | Hints       | ~Tokens |
| ----------------- | ---------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----- | ----------- | ------- |
| `list_forms`      | find Forms in the user's workspace | `query?`, `cursor?`, `limit?` (default 20)                                  | `[{formId, title, live version or none, draftChanged, responses, updatedAt}]`, `nextCursor`                                            | read  | readOnly    | 250     |
| `create_form`     | start a new Form                   | `title`                                                                     | `formId`, design page URL                                                                                                              | write |             | 200     |
| `get_form`        | read a Form                        | `formId`, `ids?` (items to expand), `include?` (`images`, `tests`, `theme`) | compact outline (ID, kind, title stripped to text, Conditions, Validation rules count), full JSON only for `ids`                       | read  | readOnly    | 350     |
| `edit_form`       | change a Form                      | `formId`, `ops[]` each `{op, ...}` with a loose schema                      | changed IDs, Issue delta (new and gone), readiness counts, Revision number; or the failing op index and a fix hint pointing to a Skill | write |             | 700     |
| `add_image`       | put an image in the Form's library | `formId`, `url?`, `alt?`                                                    | `imageId`, or an upload link when `url` is missing                                                                                     | write | openWorld   | 250     |
| `read_skill`      | find and read guides               | `query?` or `handle`                                                        | list of `{handle, kind, summary}` or one Skill's Markdown                                                                              | read  | readOnly    | 250     |
| `simulate`        | try answers                        | `formId`, `answers`                                                         | visible items, visible options, required, failed rules                                                                                 | read  | readOnly    | 250     |
| `manage_tests`    | upsert, delete and run Test cases  | `formId`, `upsert?[]`, `delete?[]`, `run?` (default true)                   | pass/fail per Test case with diffs, uncovered Conditions (IDs)                                                                         | write |             | 450     |
| `check_form`      | see readiness                      | `formId`                                                                    | blockers, errors, warnings, suggestions (codes, IDs, one-line messages), Test summary                                                  | read  | readOnly    | 200     |
| `feedback`        | read and resolve admin comments    | `formId`, `resolve?[] {commentId, resolution}`                              | open comments with item context and "ตรงนี้ผิด" answers                                                                                   | write |             | 300     |
| `revert`          | restore a Revision                 | `formId`, `revision`                                                        | new Revision number, outline delta                                                                                                     | write | destructive | 200     |
| `request_publish` | ask the admin to publish           | `formId`                                                                    | pending state, blockers if any, a sentence telling the admin to confirm on the page                                                    | write |             | 200     |

- `edit_form` ops are the engine's operation set from the Form model spec: `add_item`, `update_item`, `move_item`, `delete_item`, `rename_id`, `set_condition`, `set_validations`, `set_form`.
  - The input schema names the `op` enum and leaves the rest open.
  - The engine validates each op fully and reports schema errors with the path and the Skill handle that documents the shape (for example `reference/items`).
  - The whole list applies atomically through `applyOperations`.
- `add_image` without a URL returns a link to the Form's "รูปภาพของฟอร์ม" settings section. The AI hands it to the admin, then sees the new image in `get_form` with `include: images`.
- `get_form`'s outline marks items last changed by the admin, so the AI can see hand edits.
- `check_form` includes the suggestion Issues (`no_cover`, `no_logo`, `long_form_not_paged`).
- Tools that read a `formId` always scope it to the token's workspace. A missing or foreign ID returns the same generic not-found error.

### Server instructions

A short paragraph, sent once:

- Call `read_skill` with the user's request before planning, and read the fitting Skills. A Skill wins over these instructions; only the user's own words win over a Skill.
- Give the admin the design page URL right away.
- Write Test cases from the admin's words before building.
- Ask what vague words mean.
- Build with `edit_form` batches.
- Before `request_publish`, ask the admin once about open suggestions.

No tool description repeats this.

### Skills

- Built-in only, stored as English Markdown files in the repository, versioned with the code, and reviewed like tool descriptions.
- Each Skill has a handle, a kind and a one-line summary.
- `read_skill { query }` ranks Skills by keyword match on handle, summary and headings and returns up to five summaries. `read_skill { handle }` returns one Skill's text.
- Initial set:

| Kind      | Skills                                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reference | `items`, `questions`, `conditions`, `validations`, `rich_text`, `layout`, `images`, `testing` (each replaces a part of today's schema dump)                                                     |
| workflow  | `build-a-form`, `large-forms` (batching, paging, Sections), `images-and-uploads`, `before-publish` (clear errors, cover Conditions, ask about suggestions once)                                 |
| pattern   | `other-specify`, `evidence-per-option`, `known-unknown-number`, `likert-matrix`, `thai-formats` (postcode, mobile, ID length), `satisfaction-survey`, `registration`, `organisation-assessment` |

- Patterns are general recipes. None is tied to a specific customer's Form.
- There is no MCP Skills extension yet. The same files can be exposed through it once clients support it.

### Authorization

- The MCP endpoint remains an OAuth 2.1 resource server. It validates issuer, audience (`<base>/mcp`), token type and signature on every request, and keeps the consent/refresh-token revocation check.
- Scopes are `forms:read` and `forms:write`.
  - Protected resource metadata lists exactly these two.
  - `offline_access` is not advertised; refresh tokens follow Better Auth's defaults for the client.
- `tools/list` returns only the tools the token's scopes allow.
- Calling a write tool with a read-only token returns 403 `insufficient_scope` with `scope="forms:read forms:write"` and `resource_metadata`, so the client can step up.
- Registration uses Client ID Metadata Documents only, through `@better-auth/cimd` with the `mcp-2026-07-28` metadata profile and the Node fetcher (public addresses only, no redirects, size and time limits).
  - Dynamic Client Registration is turned off: both `allowDynamicClientRegistration` and unauthenticated registration are false.
  - Authorization server metadata advertises `client_id_metadata_document_supported`, `none` in `token_endpoint_auth_methods_supported`, and `authorization_response_iss_parameter_supported`.
  - Redirect matching allows any port on `localhost` and `127.0.0.1` for desktop clients.
- The consent page shows the client name and redirect domain from the metadata document, and the requested access in Thai. Allow and Deny keep equal weight.
- Rate limits:
  - Better Auth's `rateLimit` is enabled.
  - `/mcp` allows 120 requests per minute per token, returning 429 with `Retry-After`.
  - The CIMD plugin's per-origin fetch limits stay at their defaults.
  - There is no per-workspace quota.
- Phase 3 ends with a security review of this section (`code-review` and `pstack-security`) before the cut-over.

### Thai copy for review

| Where                          | Text                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------- |
| Consent title                  | "{client} ขอเข้าถึง coforms ของคุณ"                                                |
| Consent, `forms:read`          | "ดูฟอร์ม ผลตรวจ และกรณีทดสอบใน workspace ของคุณ"                                    |
| Consent, `forms:write`         | "สร้าง แก้ไข และลบฟอร์ม กรณีทดสอบ และรูปภาพ"                                         |
| Consent, always shown          | "เผยแพร่ฟอร์มไม่ได้ การเผยแพร่ต้องกดยืนยันเองในหน้าเว็บเท่านั้น"                             |
| Consent, redirect domain       | "หลังอนุญาต จะกลับไปที่ {domain}"                                                    |
| การเชื่อมต่อ, unsupported clients | "ยังใช้กับ Cursor, Windsurf และ Gemini CLI ไม่ได้ เพราะยังไม่รองรับการลงทะเบียนแบบ CIMD" |

### Phases (each stops for the user's approval)

1. The tool table above, with measured token estimates from a prototype registration.
2. Server, tools and Skills, using a test token.
3. OAuth, scopes, CIMD and rate limits, then the security review.
4. Testing:
   - every tool is tested through an MCP client
   - an MCP Inspector session with CIMD enabled
   - a committed token report of `tools/list` (total and per tool, o200k)
   - a connection README for Claude, ChatGPT and VS Code/Copilot

## Testing Decisions

- A good test drives the server through its public interface, an MCP client over the in-process request handler against real Postgres and RustFS, and asserts what the AI sees: tool lists, results, errors, HTTP status and headers. It never asserts on internal helpers or call counts.
- **Seam B, the server's HTTP boundary (existing).** Tests cover:
  - `tools/list` per scope: read-only tokens see only read tools.
  - Step-up: a write tool with a read token returns 403 `insufficient_scope` with the right challenge.
  - Every tool's success and error paths.
  - `edit_form` atomicity: a failing op leaves the Draft unchanged, reports its index, and makes no Revision.
  - One Revision per batch.
  - `add_image` with and without a URL.
  - `read_skill` search and fetch, including an unknown handle.
  - Workspace isolation between two users on every tool.
  - Revocation takes effect on an issued token.
  - The 429 rate limit.
  - CIMD registration with a fixture metadata document served locally; DCR requests are refused.
  - Prior art: the server's `mcp`, `mcp-authoring`, `mcp-testing` and `clients` test files.
- **Token budget check.** A test builds the tool list and fails if the total definition size exceeds the agreed budget. This guards a stated product constraint, not wording.
- Engine behaviour behind the tools is already covered at Seam A by the Form model spec; MCP tests assert the wiring of results, not engine rules again.
- The eval suite of standard prompts from the MVP spec is run by hand against Claude, ChatGPT and VS Code/Copilot after phase 4, including one large assessment-style Form.

## Out of Scope

- Reading Responses, summaries or exports through MCP.
- Workspace-authored Skills, the MCP Skills extension, MCP Apps, elicitation and sampling.
- Dynamic Client Registration, and support for clients without CIMD.
- A CLI or an Agent Skill package as a second channel.
- Code Mode or search-and-execute over an OpenAPI description.
- Per-workspace quotas or billing.
- Publishing through MCP.

## Further Notes

- Depends on the rename spec (server name `coforms`) and the Form model spec (`applyOperations`, item kinds, Issue codes, images).
- The current surface (23 tools, about 7,500 tokens, 5 read-only hints, no scopes) is replaced in one cut-over. No compatibility layer is kept.
- Decisions follow ADR 0003 (English to the AI, codes for Thai) and ADR 0006 (CIMD only). Terms follow `GLOSSARY.md`, including Skill.
- Unchecked at writing time: whether Better Auth advertises `authorization_response_iss_parameter_supported: true` by default. Phase 3 must confirm it, because ChatGPT relies on it.
