# Grill state: coforms (rename + example-form coverage + rich forms + MCP)

Working notes for the grill stage only. Not a spec. Delete once the spec is written.
Base: `origin/main` (UX redesign #3). The branch was rebased onto it on 2026-12-14.

## Settled

- Base the work on the redesign (`origin/main`); the agent picks rebase or fast-forward. (Q1)
- Product name is **coforms** everywhere (code, packages `@coforms/*`, UI, docs, MCP server name, compose, DB, bucket, backups, deploy dir). The GitHub repo and remote keep `survey-harness`. The checkout folder keeps `survey-harness`. (Q2, Q3)
- Mascot: a koala.
- Host is `coforms.codesook.dev`. (Q3, Q5)
- The database and all stored data may be reset; no data migration. (Q4)
- Change the browser prefixes with no fallback. (Q6)
- Old docs get the new name, with a note where they recorded the old one. No ADR for the rename. (Q7)
- A Form of about 1,000 items must build, check, test and fill. (Q8)
- Batch authoring (`apply_operations` / `edit_form` with `ops[]`, one Revision per call). (Q9; folded into Q25)
- Validation rules: `validations: [{ rule: CEL, message }]` on a question, with arithmetic, `size()`, `matches()`, `max`/`min`. This needs a new ADR extending ADR 0002. (Q10)
- Add a `url` question type. (Q11)
- Number `integer` becomes `decimals`. (Q12)
- Add `placeholder` to text-like questions. (Q13)
- No built-in "other: specify", no form-level upload defaults, no repeating groups, no auto numbering, no month/year picker. (Q14)
- The "text-only question" in the example form is a workaround for the old platform; formatted static text replaces it.
- Rich text is wanted; the Form stays a JSON tree and rich text is stored as a restricted Markdown subset in its fields (Q16). The exact subset is Q17.
- Wordmark: lowercase "coforms", type only, paired with the koala; no Thai name. (Q32)
- Koala mascot: favicon/app icon, wordmark lockup, empty states, sign-in, 404/error, landing hero; on respondent pages only in the small powered-by footer. The AI draws a flat SVG in teal/neutral, about 4 poses. (Q33)
- Prefixes: cookie `coforms` (a colon is not allowed in cookie names), localStorage `coforms:`, Form theme CSS `--co-*`. (Q34)
- Drop `forms.codesook.dev` with no redirect. (Q35)
- Form `layout`: `scroll` or `paged`; in `paged`, one Section is one page, and Sections gain `show_if` (a hidden Section is skipped). No goto. (Q36)
- Paged navigation: back allowed, progress "หน้า n/m" over visible pages, save on every page change, resume returns to the last page. (Q37)
- Member accounts are platform-wide, with a "คำตอบของฉัน" page across all Forms, on the same Better Auth identity as admins. (Q38)
- Members sign in with Google only for now; LINE later. (Q39)
- After submit, the ending card offers to keep a copy; signing in links the Response. A Member signed in before starting links automatically and resumes across devices. (Q40)
- Members read their Responses read-only, rendered with the pinned Version, files included; no edit, no delete. (Q41)
- The Form's admin never sees which Member sent a Response. (Q42)
- No "members only" Form option and no switch to hide the offer. (Q43)
- Format presets (Thai postcode, mobile, ID length) are recipes in `schema_help`, not schema fields. (Q44)
- Prefill now: from URL parameters, and from the Member profile (email, name). Prefill from a previous Response comes later. (Q45)
- Own date picker that fits the theme: Thai months and พ.ศ. per Form language, `minDate`/`maxDate`, dynamic bounds through Validation rules; native time input on phones. (Q46)
- Markdown subset: bold, italic, inline code, links (`https`, `mailto`), bullet and numbered lists, line breaks; no raw HTML, inline images or tables; titles and option labels inline only; anything else is an error Issue. (Q17)
- Group: a heading with optional Markdown body, `show_if` and children (questions, blocks, groups) inside a Section; no `#` in bodies. (Q18)
- Text block: Markdown, not answerable, `show_if`, `style` plain/note/warning from the theme. (Q19)
- Groups, blocks, images and rows have IDs for move/delete/comment/highlight; never in CEL, Responses, CSV or cleaning. (Q20)
- Image item: fetched by URL (PNG/JPEG/WebP), required `alt`, optional `caption`, `size` small/medium/large/full; no gallery. Option images are reopened (Q61 to Q65). (Q21)
- Logo `size` small/medium/large and `align` start/center. (Q22)
- `align` start/center/end on text blocks, images and group headings; questions always start-aligned. (Q47)
- Row item: 2 to 3 columns, `valign` top/center/bottom, widths equal/1:2/2:1, stacks below about 640px. (Q48)
- No per-block spacing or width; spacing comes from tokens. (Q49)
- MCP is rebuilt as one new surface, cut over at once; existing users and data are ignored. Phase gates from the handoff: tool table approval, build, scopes/OAuth review, tests + Inspector + token report + README. (Q23)
- MCP jobs: find Forms within the user's workspace, create (hundreds of items), read Form and state, edit structure, Conditions and Validation rules, branding and layout, simulate, Test cases, readiness, admin comments, revert, request publish. No Response reading. (Q24)
- Tools: `list_forms`, `create_form`, `get_form`, `edit_form` (`ops[]`, atomic, one Revision), `add_image`, `schema_help`, `simulate`, `manage_tests`, `check_form`, `feedback`, `revert`, `request_publish`. (Q25)
- `edit_form` has a loose input schema (`op` enum + `item` object); the engine validates and errors point to `schema_help {topic}`. Target: all definitions at most 5,000 tokens. (Q26)
- Output: compact JSON, outline by default, write results carry only changes, issue deltas and readiness counts, paginated lists with small default limits. (Q27)
- Scopes `forms:read` and `forms:write`; `tools/list` filtered by scope; step-up through 403; `destructiveHint` on revert and deletes; Thai consent text says the client can read, create, edit and delete Forms but never publish. (Q28)
- SDK v2 and spec 2026-07-28. Client registration is CIMD only (`@better-auth/cimd`); DCR is off. Clients without CIMD (Cursor, Windsurf, Gemini CLI as of Dec 2026) are not supported. `offline_access` is not advertised. (Q29)
- Rate limits: 120 req/min per token on `/mcp`, Better Auth `rateLimit` on; no per-workspace quota. (Q30)
- Workflow guidance lives once in the server `instructions`; tool descriptions say only when to use them; English (ADR 0003). (Q31)
- Optional cover image: `cover { fileId, alt, height short|tall }`, full width above the logo, via `add_image`; no focal point, no overlap. Never required. (Q50)
- `edit_form` ops: `add_item`, `update_item`, `move_item`, `delete_item`, `rename_id`, `set_condition`, `set_validations`, `set_form`. (Q51)
- `schema_help` topics: `overview`, `items`, `conditions`, `validations`, `rich_text`, `layout`, `testing`. (Q52)
- `schemaVersion` stays `1` with the new meaning (DB is reset). (Q53)
- New Issue codes: `rich_text_unsupported`, `link_scheme_not_allowed`, `image_missing_alt`, `validation_syntax`, `validation_type_mismatch`, `validation_forward_reference`, `group_empty` (warning), `row_column_count`, `section_never_visible`; each with Thai text. (Q54)
- Keep the full Condition coverage gate; `check_form` lists uncovered Conditions compactly. (Q55)
- Anyone can become a Member with Google; only `ALLOWED_EMAILS` get an admin workspace during the MVP; Members cannot connect MCP. (Q56)
- Connection guide and README cover Claude, ChatGPT, VS Code/Copilot, and say Cursor, Windsurf and Gemini CLI are not supported. (Q57)
- Four specs in order: rename, Form model, MCP, Members. (Q58)
- Thai copy is drafted in the spec stage for review. (Q59)
- ADRs after the grill: CEL extension for Validation rules, Markdown subset over rich-text JSON, CIMD-only registration. (Q60)
- Option images on `single_choice`, `multi_choice`, `dropdown`, `ranking`: optional, about 48px left of the label; label always required; image decorative; not on `matrix`. (Q61)
- Every image (option, item, logo, cover) is copied into our S3, fetched from a URL or uploaded; never hotlinked. (Q62)
- Admin uploads images on the Form's settings page ("รูปภาพของฟอร์ม"); `get_form` lists them for the AI; images are per Form, no workspace library yet. (Q63)
- Every `dropdown` becomes our own listbox: keyboard and screen reader, search above about 10 options, bottom sheet on phones. (Q64)
- Options render as a list only this round; `optionLayout: cards` and tap-to-zoom later. (Q65)
- The admin can edit text (titles, descriptions, text block bodies, option labels, welcome, ending) on the design canvas in a Markdown box with preview, saved as admin Revisions; structure, Conditions and Validation rules stay with the AI; last save wins, revertable. This lifts the redesign's "no admin editing" rule for text. (Q66)
- Unused-feature hints are suggestion Issues (`no_cover`, `no_logo`, `long_form_not_paged`, more later). The AI sees them in `check_form` and asks the admin once before requesting a publish; the admin sees them under คำแนะนำ in the readiness sheet. (Q67)
- `add_image` without a URL returns an upload link to the Form's images page; the AI gives it to the user, then finds the new `fileId` through `get_form`. (Q68)
- `schema_help` becomes `read_skill`: `{ query }` lists fitting Skills (handle + one line), `{ handle }` returns one; the server `instructions` tell the AI to call it with the user's request before planning. Still 12 tools. (Q69)
- Skill kinds: reference (schema topics), workflow (build from scratch, large Forms, images, before requesting a publish), pattern (general Form recipes such as other-specify, evidence per option, known/unknown number, Likert via matrix, Thai format presets, satisfaction survey, registration, organisation assessment). (Q70)
- Only built-in Skills, English Markdown in the repo, versioned with the code; no workspace-authored Skills yet. (Q71)
- No MCP Skills extension yet; the same Skills can be exposed through it later. (Q72)
- AI guide only; no Thai how-to pages for admins this round. (Q73)

## Status

Grill confirmed by the user on 2026-12-14. Next stage: to-spec (four specs, Q58), after the user says so.

## Manual steps after the work (operator)

- Cloudflare Tunnel: add the public hostname `coforms.codesook.dev`.
- Google OAuth client: add the new redirect URIs and authorised origin.
- Server: create `~/coforms` with `.env.prod`; the old `~/survey-harness` stack, volumes and backups can be removed.
- Re-add the MCP connector in each AI client with the new URL.
- AI clients without CIMD support (Cursor, Windsurf, Gemini CLI) can no longer connect.
