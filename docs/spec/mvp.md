# MVP spec: MCP-native form builder

## Problem Statement

A small business owner in Thailand wants a survey (for example a car service centre's post-repair survey) with conditional questions, nested follow-ups, filtered choices and photo uploads. Today they have two bad options. Drag-and-drop builders such as Google Forms or Formbricks make conditional logic tedious and easy to get wrong: a rule like "rating below 2" silently leaves a rating of exactly 2 unhandled, and nobody notices until real answers arrive. Builders with a built-in AI tie the owner to that vendor's model and hide what the AI changed.

The owner already pays for an AI client (Claude, ChatGPT, Cursor). They want to describe the form in plain words to that AI, watch it being built, try it themselves, and publish it with confidence that the logic is correct. Respondents fill in forms on their phones and are often interrupted, so a half-finished form must not be lost.

## Solution

The admin connects their own AI client to our MCP server and builds the form by chatting. Our system has no LLM. It is a deterministic engine that stores, validates, simulates and serves forms.

- Every edit the AI makes is checked at once. Broken references, condition cycles, unreachable questions and gaps between conditions come back to the AI with a suggested fix.
- Before building, the AI writes test cases from the admin's own words. Publishing is blocked until every test passes and every condition is covered by a test.
- A live preview page beside the chat shows the form changing in real time. The admin can try the form, leave comments for the AI, revert any change, and publish. Only a person can publish.
- Respondents open a public link and fill in a normal web form with no AI. Their progress is saved on the server, so they can continue later in the same browser or on another device through a copied link.
- The admin sees all Responses in one table and exports them to CSV or Excel.

## User Stories

### Connecting and signing in

1. As an admin, I want to sign in with my Google account, so that I do not have to manage another password.
2. As an admin, I want a personal workspace created for me on first sign-in, so that I can start building without setup.
3. As an admin, I want to add the MCP server to my AI client with one URL, so that my AI can build forms for me.
4. As an admin, I want my AI client to authorise through a standard OAuth sign-in in my browser, so that I never paste secret tokens into the chat.
5. As an admin, I want the AI's access limited to my own workspace, so that it cannot read or change anyone else's Forms.
6. As an admin, I want to revoke an AI client's access, so that a client I no longer use cannot keep editing my Forms.

### Building a Form through the AI

7. As an admin, I want to ask my AI to create a Form and receive a live preview link, so that I can watch the Form being built.
8. As an admin, I want the AI to restate my requirements as test cases before it builds anything, so that misunderstandings surface before the Form exists.
9. As an admin, I want the AI to ask me what vague words like "low score" mean, so that the Conditions match my intent.
10. As an admin, I want questions to have readable IDs such as `q_has_car`, so that the AI and I can refer to them unambiguously across many edits.
11. As an admin, I want to group questions into sections, so that a long Form stays organised.
12. As an admin, I want a question to have child questions that appear only under it, so that follow-ups sit with the question that triggers them.
13. As an admin, I want a question to appear only when a Condition on earlier answers holds, so that respondents see only relevant questions.
14. As an admin, I want a question to become required only when a Condition holds, so that follow-ups are mandatory only when they apply.
15. As an admin, I want individual choices to appear only when a Condition holds, so that, for example, services offered depend on the vehicle type chosen earlier.
16. As an admin, I want Conditions written in a short readable form such as `q_rating <= 2 && q_fuel == 'ev'`, so that I can read them myself on the preview page.
17. As an admin, I want text, long text, number, email, phone and date/time questions, so that I can collect basic details.
18. As an admin, I want single choice, multi choice and dropdown questions, so that respondents can pick from options.
19. As an admin, I want rating, NPS, matrix and ranking questions, so that I can measure satisfaction and preferences.
20. As an admin, I want consent and signature questions, so that respondents can agree to terms.
21. As an admin, I want file upload questions limited by file type, file size and file count, so that I receive photos of a damaged part and nothing harmful or huge.
22. As an admin, I want the AI to move, update and delete questions, so that I can reshape the Form by talking.
23. As an admin, I want a question ID or option value that has never been published to be renameable, with every Condition that refers to it updated automatically, so that cleaning up names never breaks logic.
24. As an admin, I want question IDs and option values that have been published to stay fixed, so that existing Responses keep matching their questions.
25. As an admin, I want to add my logo, so that the Form looks like my business.
26. As an admin, I want to set a brand colour, text colour, corner roundness and background, so that the Form matches my brand.
27. As an admin, I want a welcome card, so that respondents know what the Form is for before they start.
28. As an admin, I want an ending card, so that respondents get a thank-you message after submitting.

### Validation

29. As an admin, I want every AI edit checked immediately, so that mistakes are caught while the AI is still working.
30. As an admin, I want references to missing questions, or to questions that come later, reported, so that no Condition depends on an answer that cannot exist yet.
31. As an admin, I want Condition cycles reported, so that the Form can never deadlock.
32. As an admin, I want type mismatches reported (for example comparing a rating with text), so that Conditions do what they say.
33. As an admin, I want a choice filter that can leave zero choices reported, so that respondents never face an empty question.
34. As an admin, I want a question that is required but can be hidden reported, so that I decide deliberately whether that is correct. (Later removed: `required` means required while shown, so a hidden question is never required and needs no report.)
35. As an admin, I want file upload questions without type or size limits reported, so that I do not accept anything by accident.
36. As an admin, I want questions that can never be shown reported, so that I can remove dead questions.
37. As an admin, I want gaps between Conditions reported (for example `< 2` and `>= 3` leave 2 unhandled), so that no respondent falls through the logic.
38. As an admin, I want paths that are unusually long reported, so that I can keep the Form short enough to finish.
39. As an admin, I want each issue to carry a severity of error, warning or suggestion, so that I know what blocks publishing and what is advice.
40. As an AI client, I want each issue to include a concrete suggested fix, so that I can repair the Form without guessing.
41. As an AI client, I want Condition syntax errors to point at the exact position and suggest the likely intended question ID, so that I can correct a typo in one step.

### Testing the logic

42. As an AI client, I want to simulate a set of answers and get back which questions and choices would be shown and which are required, so that I can check behaviour without a browser.
43. As an AI client, I want to store test cases that pair answers with expected visible questions, so that the admin's intent is checked on every change.
44. As an AI client, I want to run all stored test cases and see which fail and why, so that I can fix the Form or ask the admin.
45. As an admin, I want publishing blocked while any test fails, so that a Form that contradicts my requirements never goes live.
46. As an admin, I want publishing blocked while any Condition has no test exercising it, so that every piece of logic is checked.

### Live preview

47. As an admin, I want the preview page to update within a second of each AI edit, so that I can follow along beside the chat.
48. As an admin, I want new and changed questions highlighted, so that I can see what the last edit did.
49. As an admin, I want an activity feed with lines such as "added Q3.1", "found condition gap, fixing" and "tests 4/4 passing", so that I understand what the AI is doing.
50. As an admin, I want a structure view showing the question tree, its Conditions and open issues, so that I can review the logic at a glance.
51. As an admin, I want a try mode where I fill in the Form as a respondent, so that I can feel how it behaves.
52. As an admin, I want try mode to switch between mobile and desktop widths, so that I can check both layouts.
53. As an admin, I want my try-mode answers kept as Test responses, separate from real Responses, so that my experiments never pollute real data.
54. As an admin, I want to mark a try-mode path as "save as test", so that a path I approve becomes a test case.
55. As an admin, I want to mark a try-mode path as "this is wrong" with a note, so that the AI can fix the behaviour I saw.
56. As an admin, I want to comment on any question, so that I can give the AI precise feedback.
57. As an admin, I want to tell my AI "fix per comments" and have it read my open comments, so that the preview page and the chat work together.
58. As an admin, I want comments the AI has addressed marked as resolved, so that I can see what is left.
59. As an admin, I want every edit recorded as a Revision, so that I can see the history of the Draft.
60. As an admin, I want to revert the Draft to any Revision, so that I can undo a bad change by the AI.
61. As an admin, I want the preview page to work in any browser on its own, so that I do not depend on my AI client supporting in-chat previews.

### Publishing

62. As an AI client, I want to request a publish, so that the admin is prompted to confirm it.
63. As an admin, I want publishing to require my click on the preview page, so that the AI can never publish on its own.
64. As an admin, I want the publish button enabled only when there are no errors and all tests pass, so that I cannot publish a broken Form by accident.
65. As an admin, I want a public link once the Form is published, so that I can share it.
66. As an admin, I want the link to stay the same across Versions, so that links I already shared keep working.
67. As an admin, I want edits to a published Form to go into the Draft without affecting the live Version, so that respondents never see half-finished changes.
68. As an admin, I want publishing the Draft to create the next Version, so that I can improve a live Form safely.
69. As an admin, I want Test responses discarded when I publish, so that the next round of testing starts clean.

### Responding

70. As a respondent, I want to open the link and fill in a normal web form without signing in, so that answering is quick.
71. As a respondent, I want only the questions that apply to me to appear as I answer, so that the Form feels short.
72. As a respondent, I want follow-up questions to appear under the answer that triggered them, so that the flow makes sense.
73. As a respondent, I want choices filtered by my earlier answers, so that I only see options that apply.
74. As a respondent, I want to upload photos from my phone, so that I can show the problem.
75. As a respondent, I want clear messages when a file is the wrong type, too large or one too many, so that I can fix it.
76. As a respondent, I want my progress saved on the server as I go, so that I lose nothing if I close the tab.
77. As a respondent, I want to reopen the link in the same browser and continue where I left off, so that interruptions do not cost me my answers.
78. As a respondent, I want to copy a "continue later" link, so that I can finish on another device.
79. As a respondent, I want my uploaded files still attached when I continue, so that I do not upload them again.
80. As a respondent, I want the questions to stay the same while I am partway through, even if the admin publishes a new Version, unless the new Version is a Compatible Version or I choose to start over on it, so that the Form does not change under me.
81. As a respondent, I want a clear message when my saved progress has expired, so that I know to start again.
82. As a respondent, I want the welcome card before the first question and the ending card after I submit, so that the experience feels finished.
83. As an admin, I want the server to re-check every submission, drop answers to hidden questions and re-check required questions, so that a tampered browser cannot store invalid data.
84. As an admin, I want Partial responses deleted after 30 days, so that abandoned data does not pile up.
85. As an admin, I want uploaded files that belong to no Response or Partial response deleted, so that storage does not fill with orphans.

### Responses

86. As an admin, I want a table of all Responses to a Form, so that I can read the results.
87. As an admin, I want Responses from every Version in one table with a column for the Version, so that I see all results together.
88. As an admin, I want a column for every question that ever existed, left empty where a Version did not have it, so that removed or added questions never hide data.
89. As an admin, I want answers shown with current labels while stored as question IDs and option values, so that rewording a question never breaks old data.
90. As an admin, I want to open uploaded files from the table, so that I can see the photos respondents sent.
91. As an admin, I want to export Responses to CSV, so that I can use them in any tool.
92. As an admin, I want to export Responses to Excel, so that I can open them directly in a spreadsheet.

### Operating the service

93. As the operator, I want the whole system to run with Docker Compose on my home lab, so that hosting costs nothing extra.
94. As the operator, I want one public domain behind my existing Cloudflare Tunnel, with the MCP endpoint, the public Form links and the admin pages on separate paths, so that no router ports are opened.
95. As the operator, I want a daily database backup stored off the main disk, so that a disk failure does not lose customer data.

## Implementation Decisions

### Modules

- **Form engine** (new workspace package, no IO, runs in the browser and on the server). It owns the form schema, Conditions, authoring operations, validation, simulation, test running and submission cleaning. Every other module calls it; none reimplements its rules. Its public interface:
  - `parseForm(json)` checks a document against the schema and returns the typed Form or schema errors.
  - `applyOperation(form, op)` applies one authoring operation (add, update, move or delete a question; set a Condition; rename an ID; set theme, welcome or ending) and returns the new Form plus the layer 1 and 2 issues. Renames rewrite every Condition that refers to the old ID and are refused for IDs present in any published Version.
  - `validate(form)` returns layer 1 (static) and layer 2 (path exploration) issues, each with a severity, a location and a `suggested_fix`.
  - `simulate(form, answers)` returns the visible questions, the visible choices per question and the required questions.
  - `runTests(form, testCases)` returns each test's pass or failure with a diff, plus the Conditions that no test exercises.
  - `cleanSubmission(version, answers)` drops answers to hidden questions and returns the cleaned answers or the missing required questions.
- **Server** (existing Elysia app). It hosts the MCP endpoint, the admin API, the respondent API, the SSE stream for the preview page and a daily cleanup job. It is a single deployable with one database and one auth system.
- **Web** (existing TanStack Start app). It holds the admin pages (Forms list, preview page, Responses table) and the public respondent page. The respondent page and try mode render Forms with the same engine functions.
- **Database** (existing Prisma package). It gains the domain tables listed below.
- **Auth** (existing Better Auth package). It gains Google sign-in and the OAuth provider for MCP clients.

### Form schema

- The single source of truth is a Zod 4 schema in the engine. The MCP tool input schemas are generated from it with `z.toJSONSchema`, and the server validator and renderer types come from the same definitions.
- Every Form document carries a `schemaVersion` from the first release.
- The Form is a tree: sections contain questions; questions may contain child questions. There is no goto or jump logic.
- IDs are readable and stable (`q_has_car`, option value `ev_tesla`), never UUIDs.
- A question has a type-specific config, an optional `show_if`, an optional `required_if` (or a plain `required`), and for choice types, options each with a `value`, a label and an optional `show_if`.
- File upload questions carry allowed types, a maximum size and a maximum count.
- Branding: logo, theme (brand colour, text colour, roundness, background), one welcome card and one ending card.

### Conditions

- Conditions are CEL strings evaluated with `@bufbuild/cel` (see ADR 0002), restricted to comparisons, `&&`, `||`, `!`, `in`, `has()`, literals and question IDs. Anything else is a validation error.
- In a Condition, a question ID evaluates to that question's answer value (option `value` for choices, a list of values for multi choice). A hidden or unanswered question is unset. Unset behaves like a CEL evaluation error: `&&` and `||` absorb it when the other side decides the result (`true || unset` is `true`), and a Condition whose final result is still an error is `false`. So `!(q_has_car == 'yes')` is `false` while `q_has_car` is unset, hiding cascades down every chain of dependent questions, and respondents never see an evaluation error. `has(q_x)` tests whether a question is answered.
- Static checks and path exploration walk the standard CEL AST. Path exploration enumerates choice values and boundary values of numeric comparisons (for `< 2` it tries 1, 2 and 3).

### Domain model and storage

- Tables: workspace (one per user in the MVP), Form, Draft (at most one per Form), Revision (full Draft snapshot per edit, with author: which AI client or the admin), Version (immutable snapshot, numbered), test case (belongs to the Draft), comment (on a question, open or resolved), pending publish, Response (pinned to a Version), Partial response (pinned to a Version, resume token, expiry), Test response (pinned to the Draft), uploaded file (owner Partial response or Response) and activity entry.
- A Revision stores the whole Draft document, not a diff. Revert copies that snapshot into the Draft as a new Revision.
- Responses and Partial responses store question IDs and option values, never labels.
- Publishing turns the Draft into the next Version, points the Form's link at it and deletes the Draft's Test responses. Published question IDs and option values become fixed.

### MCP server

- Remote MCP over streamable HTTP on one path of the server. Authorisation uses Better Auth with `@better-auth/oauth-provider` (dynamic client registration, PKCE, protected resource metadata). Each token is scoped to the signing-in user's workspace.
- Tools (target 15–20): `create_form` (returns the preview URL), `get_form`, `describe_schema`, `add_question`, `update_question`, `move`, `delete_question`, `rename_id`, `set_condition`, `set_theme`, `set_welcome`, `set_ending`, `simulate`, `add_test_case`, `run_tests`, `lint_form`, `get_feedback`, `revert`, `publish`.
- Every write tool returns the new state summary and the layer 1 and 2 issues with `suggested_fix`. Tool descriptions and error messages instruct the AI to write test cases from the admin's words before building and to ask the admin about vague terms. Tool descriptions are a product surface and are versioned with the code.
- `publish` only creates a pending publish and returns a message telling the admin to confirm on the preview page. It never publishes.
- Sampling is not used. Elicitation and MCP Apps are not used in the MVP.

### Admin web

- The preview page subscribes to a Server-Sent Events stream for its Form. The server emits an event after every Draft change, test run, comment change and publish.
- Structure view, try mode with mobile and desktop widths, comments, the Revision list with revert, the activity feed and the publish button all live on the preview page. The publish button confirms a pending publish, or creates and confirms one, only when `validate` reports no errors and `runTests` reports all passing with full Condition coverage. The server re-checks this on confirm.
- The Responses table and the CSV and Excel exports merge all Versions: one column per question ID ever published, plus a Version column.

### Respondent page and resume

- Served at a public path by Form slug. No sign-in.
- Starting a Form creates a Partial response pinned to the live Version and issues a random resume token. The token is kept in the browser for same-browser resume and can be copied as a "continue later" link. Possession of the token is the only access check.
- Answers save to the server as the respondent moves through the Form. Partial responses expire 30 days after their last save.
- File uploads go straight to RustFS through presigned URLs, then attach to the Partial response. Files survive resume. Virus scanning is not done in the MVP.
- On submit the server runs `cleanSubmission` against the pinned Version and rejects or cleans accordingly. The browser's view of visibility is never trusted.
- Nothing is sent outside the system: no email, LINE or notifications of any kind.

### Operations

- Docker Compose runs the web app, the server, Postgres, RustFS and a daily `pg_dump` backup container writing off the main disk.
- Public access comes through the operator's existing Cloudflare Tunnel on a single domain, with separate paths for the MCP endpoint, public Form links and the admin pages.
- A daily job inside the server deletes expired Partial responses and uploaded files that belong to nothing.

## Testing Decisions

- A good test drives a module only through its public interface and asserts on what a caller sees: returned issues, visible questions, HTTP responses, stored Responses. It never asserts on internal helpers, private state or call counts, and it survives a refactor that keeps behaviour.
- **Seam A, the engine's public interface.** Most MVP logic is tested here as pure input and output: a Form document and answers in, issues, visibility or cleaned answers out. The car service centre Form from the handoff is the main fixture: vehicle type, services filtered by vehicle type, a rating whose `<= 2` branch opens a nested multi choice whose "damaged part" answer opens a photo upload. Every layer 1 and layer 2 check gets at least one Form that triggers it and one that does not. Path exploration is tested on deliberate gaps (`< 2` with `>= 3`). Renames are tested for reference rewriting and for refusal after publish. The engine is built test-first.
- **Seam B, the server's HTTP boundary.** Tests send requests through Elysia's in-process request handler against real Postgres and RustFS from Docker Compose. They cover: MCP tool calls through an MCP client (create, edit, Revisions and revert, test cases, a publish request that stays pending, admin confirmation, a new Version); the respondent flow (start, save, resume by token, upload, submit, server-side cleaning, Version pinning across a publish, expiry); the SSE stream emitting after a tool call; and workspace isolation between two users.
- No automated browser tests in the MVP. The UI is a thin layer over the engine and the HTTP API, and is checked by hand in a browser.
- There is no prior art in the repository; these are its first tests.
- An eval suite of about 20 standard prompts (for example "make a product-claim form with photo upload") is run by hand against Claude, ChatGPT and Cursor after changes to tool descriptions. It is not part of the automated test suite.

## Out of Scope

- Multiple endings chosen by Condition, redirect endings, one-question-per-page layout, progress bar, Thai font, reusable workspace themes, colours picked from the logo.
- Thai/English Forms, hidden fields from URL parameters, prefill, piping, options built from earlier answers, repeating groups. The schema and Condition language must leave room for them, but the MVP does not implement them.
- Custom slugs or domains, QR codes, embeds, open and close dates, response caps, LINE or OpenGraph share previews.
- Response filters, notifications of any kind (email, LINE, in-app), webhooks, Google Sheets.
- PDPA consent tooling, data retention settings, deletion requests, spam protection, virus scanning, roles, an audit log UI, workspace members.
- Templates, Form duplication, Response summaries through tools, per-workspace limits.
- The layer 4 AI quality review and the `review_form` prompt, persona simulation through the real runtime, Question drop-off stats, post-publish suggestions.
- MCP Apps in-chat preview and publish confirmation, and Elicitation.
- Sign-in methods other than Google, and any super-admin.

## Further Notes

- The source is published under the Elastic License 2.0 (ADR 0001). Outside contributions wait for a CLA.
- The first customer segment is Thai SMEs, which decides the order of the Later items (QR codes and LINE first), not the MVP.
- `survey-harness` is a working name (later renamed to coforms).
- Domain terms follow `GLOSSARY.md`.
