# Spec: UX and visual redesign

## Problem Statement

The admin builds Forms by chatting with their own AI client, with our preview page open beside the chat. That page does not serve them well. The Form a respondent will actually see is hidden in a "Try" tab, while the first thing shown is a list of question IDs and raw Condition strings. Six tabs of equal weight (Structure, Activity, Comments, Revisions, Try, Branding) split one job into six places. The checks that decide whether the Form can be published are four engineering badges (`errors`, `warnings`, `tests x/y`, `uncovered`), and the publish button is simply disabled with no path to what blocks it. Responses sit on a separate page reached only by a button. The Forms list shows a title and a date, nothing about whether a Form is live or has answers. Connecting an AI client is explained in two places, and an empty Forms list sends the admin back to the landing page.

The look does not help either. The Catppuccin palette makes every surface the same muted blue-grey, the type is Inter with no Thai support, and the whole UI is in English while the first customers are Thai SMEs. The landing page is a block of text with three cards and no picture of the product.

There are no real users yet. The only user is the operator, and all existing data can be thrown away.

## Solution

A new admin UI in Thai, built around one idea: **the Form itself is the centre of the work.**

- Each Form gets one home with a single header (title, live dot, one readiness label, the publish button) and four sub-pages: **ออกแบบ** (design), **คำตอบ** (Responses), **ประวัติ** (history) and **ตั้งค่า** (settings).
- **ออกแบบ** is the Form rendered as a respondent sees it and fillable at once. A "แสดงตรรกะ" switch lays each question's Conditions over it in plain Thai; Issues and open comments are pinned to the question they concern. Changes the AI makes slide in where they happen.
- **ประวัติ** is one timeline of Revisions and activity, with revert.
- Publishing is always one press away. The press opens a readiness sheet that says in Thai what still blocks the publish and takes the admin to it; when nothing blocks, it confirms the next Version and hands back the public link.
- The Forms list updates live and shows each Form's state, Response count and latest AI activity. When the AI creates a new Form, a card offers to open it.
- A new visual system: neutral greys, one teal accent, status colours used only for status, light and dark modes, IBM Plex Sans Thai, Plex Sans and Plex Mono, and spring motion.
- A real landing page that shows the product working, a quieter sign-in, a clearer AI consent page, and a calmer respondent page.

Features behave as they do today. The redesign may show data the system already holds but never displayed; it adds no new capability for the admin or respondent.

## User Stories

### Navigation and orientation

1. As an admin, I want the app's main menu to hold only ฟอร์ม and การเชื่อมต่อ, so that I always know where the two things I do live.
2. As an admin, I want the theme switch and sign-out in my account menu, so that the main menu stays about my work.
3. As an admin, I want one home per Form with ออกแบบ, คำตอบ, ประวัติ and ตั้งค่า under the same header, so that everything about a Form is one click apart.
4. As an admin, I want the Form's header to stay in view on every sub-page, so that I always see its state and can publish from anywhere.
5. As an admin, I want a live dot in the header that goes quiet when the live connection drops and returns when it reconnects, so that I know whether what I see is current without being interrupted by a toast.
6. As an admin, I want each sub-page to have its own URL, so that I can reload, bookmark or share the exact view.
7. As an admin, I want to get back to the Forms list from any Form in one step, so that I never feel trapped.
8. As an admin, I want the Form home to work best at about half a screen wide, so that it fits beside my AI chat.
9. As an admin, I want the Form home to use extra width on a full screen for a side panel, so that a wide window is not wasted.
10. As an admin on a phone, I want the sub-pages as a segmented bar under the Form title and the publish button in a bar at the bottom, so that I can check Responses and publish with my thumb.

### Language and type

11. As an admin, I want the whole admin UI in Thai, so that I read it in my own language.
12. As an admin, I want the same Thai word for each domain term everywhere (ฟอร์ม, ฉบับร่าง, การแก้ไข, เวอร์ชัน, เงื่อนไข, คำตอบ, กรณีทดสอบ, เผยแพร่), so that I am never unsure whether two words mean the same thing.
13. As an admin, I want activity lines, publish blockers and Issues in Thai, so that I understand what the AI did and what is wrong.
14. As an admin, I want any message the UI has no Thai text for to still show in readable English, so that I never see a blank line or a raw code.
15. As an admin, I want Thai and Latin text and code (question IDs, Conditions) set in one matching type family, so that mixed lines look like one piece.
16. As a respondent, I want the Form set in a typeface that renders Thai properly, so that the Form reads cleanly.

### Forms list

17. As an admin, I want each Form in the list to show whether it is live (and which Version) or only a Draft, so that I can tell at a glance what respondents can reach.
18. As an admin, I want each Form to show its Response count, so that I see which Forms are collecting answers.
19. As an admin, I want each Form to show its latest AI activity and when it happened, so that I can see what my AI is working on.
20. As an admin, I want the list to update by itself as my AI works, so that I do not reload.
21. As an admin, I want a card saying my AI created a new Form, with a button to open it, so that I can jump to it when I choose without being taken there.
22. As a new admin with no Forms, I want the empty list to show how to connect my AI client right there, so that my next step is on the page I am looking at.

### Designing: the canvas

23. As an admin, I want ออกแบบ to show the Form exactly as a respondent will see it, with its branding, so that I judge the real thing.
24. As an admin, I want to fill in the Form on the canvas straight away, so that I can try it without switching mode.
25. As an admin, I want what I enter on the canvas kept as a Test response, apart from real Responses, so that trying never pollutes real data.
26. As an admin, I want a clear sign that the canvas is a test, so that I never mistake it for the live Form.
27. As an admin, I want to switch the canvas between phone and desktop widths, so that I check both layouts.
28. As an admin, I want to reset the canvas answers in one step, so that I can try another path.
29. As an admin, I want answers to questions that still exist kept when the AI changes the Draft, so that my test path survives edits.
30. As an admin, I want a "แสดงตรรกะ" switch that shows under each question when it is shown and when it is required, written in Thai (for example "แสดงเมื่อ คะแนน ≤ 2"), so that I can read the logic without knowing CEL.
31. As an admin, I want to see the raw Condition and question IDs on hover or focus, so that I can quote them to my AI exactly.
32. As an admin, I want option-level Conditions shown beside the options they filter, so that I see why a choice appears.
33. As an admin, I want child questions shown nested under the question that triggers them, so that the tree is visible.
34. As an admin, I want each Issue shown on the question it concerns, with its severity in Thai and its suggested fix, so that I see the problem where it is.
35. As an admin, I want Form-level Issues shown at the top of the canvas, so that problems with no question still show.
36. As an admin, I want an empty Draft to tell me to ask my AI for questions, so that I know why the canvas is blank.

### Designing: following the AI live

37. As an admin, I want the canvas to update within a second of each AI edit, so that I can follow along beside the chat.
38. As an admin, I want a question the AI just added or changed to ease into place and glow briefly, so that I see what the last edit did.
39. As an admin, I want the canvas never to scroll by itself when the AI edits a question out of view, so that I do not lose my place while filling it in.
40. As an admin, I want a chip saying there is a new edit below or above, which scrolls to it when pressed, so that I can catch up when I choose.

### Designing: feedback to the AI

41. As an admin, I want to comment on any question from the canvas, so that I give my AI precise feedback.
42. As an admin, I want a pin with a count on each question that has open comments, so that I see where feedback is waiting.
43. As an admin, I want a ความคิดเห็น (n) control in the canvas toolbar that lists all comments, open and resolved, so that I see what is left.
44. As an admin, I want resolved comments to show how the AI resolved them, so that I can check its work.
45. As an admin, I want "บันทึกเป็นกรณีทดสอบ" in the canvas toolbar, naming the current path as a Test case, so that a path I approve is checked on every change.
46. As an admin, I want to see whether the Test case I just saved passes, so that I know straight away if the Form disagrees with it.
47. As an admin, I want "ตรงนี้ผิด" in the canvas toolbar, with a note, so that my AI can fix the behaviour I saw.
48. As an admin, I want a "ตรงนี้ผิด" comment to have a เล่นซ้ำ action that fills the canvas with that path's answers, so that I can see again what was wrong.

### Readiness and publishing

49. As an admin, I want one readiness label in the Form header ("พร้อมเผยแพร่" or "ติดอยู่ n เรื่อง"), so that I know where I stand without reading four counters.
50. As an admin, I want the publish button always pressable, so that I can always find out why I cannot publish yet.
51. As an admin, I want pressing the label or the button to open a readiness sheet, so that the reasons are one step away.
52. As an admin, I want the sheet to list every blocker in Thai (errors, no Test cases, failing Test cases, Conditions with no covering Test case), so that I know exactly what is left.
53. As an admin, I want each blocker that points at a question to take me to it on the canvas, so that I go straight to the problem.
54. As an admin, I want the sheet to list every Test case with pass or fail and, for a failure, what differed, so that I can tell my AI what to fix.
55. As an admin, I want warnings and suggestions listed apart from blockers, so that I know what is advice and what stops me.
56. As an admin, I want the sheet to show when my AI has asked to publish, and which client asked, so that I know the request is waiting for me.
57. As an admin, I want to cancel my AI's publish request from the sheet, so that I stay in control.
58. As an admin, I want to confirm "เผยแพร่เป็น vN" only when nothing blocks, so that I never publish a broken Form.
59. As an admin, I want a clear message if the server refuses the publish because something changed meanwhile, so that I am not left guessing.
60. As an admin, I want a success view after publishing with the public link, a copy button and an open button, so that I can share it at once.
61. As an admin, I want the header to show the live Version after publishing, so that I see the change took effect.

### History

62. As an admin, I want one ประวัติ timeline holding every Revision and every activity entry in order, so that I read one story of the Draft.
63. As an admin, I want each Revision on the timeline to say in Thai what changed (for example "เพิ่มคำถาม q_rating"), who made it and when, so that I understand each step.
64. As an admin, I want activity that made no Revision (a Test case run, a publish request, a publish) shown as a small mark on the same line, so that nothing that happened is missing.
65. As an admin, I want to revert the Draft to any Revision from the timeline, with a confirmation, so that I can undo a bad AI change.
66. As an admin, I want a revert to appear as a new Revision on the timeline, so that the history is never rewritten.
67. As an admin, I want published Versions marked on the timeline, so that I see which Revision went live.

### Responses

68. As an admin, I want คำตอบ as a sub-page of the Form, so that results sit next to the Form that collects them.
69. As an admin on a wide screen, I want all Responses in one table with Version and submitted time pinned on the left, so that I can scan many answers.
70. As an admin, I want to open one Response in a sheet laid out in the Form's question order with current labels, so that I can read one person's answers comfortably.
71. As an admin, I want uploaded photos shown in the Response sheet, so that I see them without downloading.
72. As an admin on a phone, I want Responses as a list of cards that open the same sheet, so that I can read results on the go.
73. As an admin, I want CSV and Excel export in one menu, so that the header stays uncluttered.
74. As an admin, I want to load more Responses at the bottom, so that long lists stay fast.
75. As an admin, I want an empty Responses page to say how to get the public link, so that I know what to do next.

### Settings of a Form

76. As an admin, I want the public link with copy and open on ตั้งค่า, so that I can find it after the publish moment has passed.
77. As an admin, I want to see the Form's theme (brand colour, text colour, background, corner roundness) on ตั้งค่า, so that I know what my AI set.
78. As an admin, I want to upload or replace the logo on ตั้งค่า, so that the Form looks like my business.
79. As an admin, I want to see the welcome card and ending card on ตั้งค่า, so that I know what respondents see first and last.
80. As an admin, I want ตั้งค่า to tell me to ask my AI for theme and card changes, so that I know how to change them.

### Connecting AI clients

81. As an admin, I want one การเชื่อมต่อ page with the MCP URL and a copy button, so that connecting lives in one place.
82. As an admin, I want step-by-step instructions for Claude, ChatGPT and VS Code on that page, so that I can connect the client I use.
83. As an admin, I want every connected AI client listed with when it connected and when it was last used, so that I see which clients are active.
84. As an admin, I want to revoke a client with a confirmation, so that a client I no longer use cannot keep editing my Forms.

### Sign-in and consent

85. As a visitor, I want a landing page that shows the product working (an AI chat beside our live canvas), so that I understand what it does before signing in.
86. As a visitor, I want the landing page to show how the logic check catches a Condition gap, how readiness gates a publish, and how respondents can finish later, so that I see why it is better than a plain form builder.
87. As a visitor, I want the MCP URL and a Google sign-in button at the end of the landing page, so that I can start straight away.
88. As a signed-in admin, I want the landing page to send me to my Forms, so that I skip the pitch.
89. As an admin, I want a plain sign-in page with the wordmark and a Google button, so that signing in is quick.
90. As an admin authorising an AI client, I want the consent page in Thai, naming the client, the domain I will be sent back to, what the client can do and what it can never do (publish), so that I decide knowingly.
91. As an admin, I want Allow and Deny to carry equal weight on the consent page, so that I am not nudged into allowing.

### Respondent page

92. As a respondent, I want the Form on one scrolling page in larger type, with less boxing, so that it is easy to read on a phone.
93. As a respondent, I want a thin progress bar fixed at the top, so that I know how far I am.
94. As a respondent, I want a quiet "saved" status, so that I trust my answers are kept without being distracted.
95. As a respondent, I want "ทำต่อภายหลัง" to open a sheet with the continue link and a copy button, so that I can finish on another device.
96. As a respondent, I want the Form's own brand colours, logo, welcome and ending cards kept, so that the Form still looks like the business that sent it.
97. As a respondent, I want the not-found, expired and error states to match the new look, so that the experience feels finished.

### Look, motion and states

98. As an admin, I want the app to follow my system's light or dark mode by default and let me pick light, dark or system, so that it suits where I work.
99. As an admin, I want colour used for one accent and for status only, so that what is green, amber or red always means something.
100.  As an admin, I want buttons to respond the moment I press them, so that the app feels direct.
101.  As an admin on a phone, I want sheets I can drag down to close and that follow my finger, so that they behave like a native app.
102.  As an admin with reduced motion turned on, I want fades in place of slides and springs, so that motion never bothers me.
103.  As an admin, I want loading placeholders shaped like the content that is coming, so that the page does not jump when it loads.
104.  As an admin, I want every empty page to give one next step, so that I always know what to do.
105.  As an admin, I want errors shown where they happened with a ลองใหม่ button, so that I can recover in place.
106.  As an admin using the keyboard, I want every control reachable, named and with a visible focus ring, so that I can work without a mouse.

## Implementation Decisions

### Scope rule

- Every feature keeps its behaviour. The redesign may display data the system already stores or computes but never showed. It adds no new capability: no admin editing of questions, theme or cards, no Response charts, no new respondent features. The only new server behaviour is what the UI needs to display existing data: the workspace event stream, structured messages, and the read endpoints listed below.
- The existing database is discarded. Migrations are reset to a single fresh baseline; no data migration is written.

### Structured messages (ADR 0003)

- Activity entries, Revision summaries, publish blockers and engine Issues are stored and sent as a `code` with structured parameters instead of a sentence.
- The engine's Issue keeps its existing `code`, severity, location and suggested fix, and gains a `params` object carrying the values its message is built from. The English `message` and `suggested_fix.description` stay, because the MCP tools return them to the AI.
- An activity entry stores `kind` (its code), `params` and an optional link to the Revision it produced. Entries with no Revision (Test case runs, publish requested, published, publish request cancelled, form created) keep a null link.
- A Revision replaces its free-text `summary` with the list of authoring operations it applied (type and the IDs it touched), plus an author as today.
- Publish blockers become a list of `{ code, params }` with codes for: validation errors (count), no Test cases, failing Test cases (count), uncovered Conditions (count). Each blocker that concerns a question or a Test case carries its ID, so the readiness sheet can link to it.
- The web app owns one message catalogue that maps every code to Thai text built from its params. A code with no Thai entry falls back to the English message.
- MCP tool output keeps its current English wording.

### Live events

- The per-Form event stream remains and its `activity` event carries `{ kind, params }` instead of a sentence.
- A new per-workspace event stream emits when a Form in the workspace is created, its Draft changes, it is published, a Response is submitted, or an AI client is used or revoked. Events carry the Form ID and the kind of change; the page refetches.
- The Forms list and the การเชื่อมต่อ page subscribe to the workspace stream. A `form_created` event shows the "AI created a new Form" card; the app never navigates on its own.

### Read endpoints the new pages need

- The Forms list endpoint returns, per Form: title, updated time, live Version number or none, whether a Draft differs from the live Version, Response count, and the latest activity entry.
- The history endpoint returns Revisions and activity entries merged in time order, each Revision with its operations, author and whether it was published as a Version.
- A single-Response endpoint returns one Response's answers in the Form's question order with current labels and its uploaded files, for the Response sheet.
- The readiness endpoint (today's status) returns structured blockers, all Issues, and every Test case with pass/fail and its diff, so the readiness sheet needs one request.
- The comments endpoint includes resolved comments with their resolution and, for "ตรงนี้ผิด" comments, the stored answers used by เล่นซ้ำ.

### Routes

- `/` landing; signed-in admins are redirected to `/forms`.
- `/login`, `/oauth/consent` keep their roles.
- `/forms` Forms list.
- `/forms/$id` redirects to `/forms/$id/design`; sub-pages `/forms/$id/design`, `/forms/$id/responses`, `/forms/$id/history`, `/forms/$id/settings`. The readiness and publish sheet opens over any sub-page.
- `/connections` replaces `/settings/clients`.
- `/f/$slug` unchanged as a path.
- Old admin routes (`/forms/$id/preview`, `/settings/clients`) are removed, not redirected; there are no users holding links to them.

### Design canvas

- The canvas renders the Draft with the same form renderer the respondent page uses, so what the admin tries is what respondents get. Submitting creates a Test response through the existing try endpoint.
- The logic overlay is a layer over the renderer, toggled by the "แสดงตรรกะ" switch. It renders each Condition in Thai by walking the CEL AST through the engine (question IDs become question titles; operators become Thai words or symbols), and shows the raw CEL on hover or focus. Conditions the walker cannot render fall back to the raw CEL.
- Issues and comment pins attach to questions by question ID; Form-level Issues sit above the first section.
- Highlighting uses the existing changed-question set from the live preview data. When a changed question is off screen, a chip offers to scroll to it.
- เล่นซ้ำ loads a "ตรงนี้ผิด" comment's stored answers into the canvas, filtered to questions that still exist.

### Readiness and publish flow

- The publish button is never disabled for readiness. It opens the readiness sheet, which has three states: blocked (lists blockers, warnings, suggestions and Test cases), ready (shows the pending AI request if any and a "เผยแพร่เป็น vN" confirm), and published (the public link with copy and open).
- The server's publish gate is unchanged: it re-checks on confirm and refuses with the structured blockers if anything changed.

### Visual system

- The Catppuccin tokens are removed. The shared UI package gets a new token set: a neutral grey scale for surfaces and text, one teal accent for primary actions, focus and selection, and status colours (success, warning, error, info) used only for status. Every token has light and dark values; contrast meets WCAG AA for text.
- Type is IBM Plex Sans Thai with IBM Plex Sans for Latin and IBM Plex Mono for IDs and Conditions, self-hosted through fontsource. Display sizes get tighter tracking and leading; body text stays near zero tracking.
- Theme preference is light, dark or system, default system, set from the account menu.
- The stack stays Tailwind v4, shadcn components in the shared UI package, and lucide icons. Components are restyled and extended in place; no second component library.
- The wordmark is redrawn as type only. The name stays "Survey Harness" (later renamed to coforms).

### Motion

- `motion` is added for springs. Defaults follow apple-design: critically damped springs for UI, a little bounce only after a flick (sheet release), interruptible from the current value, press feedback on pointer-down.
- Sheets on phones can be dragged to dismiss with velocity handoff.
- Under `prefers-reduced-motion` every spring becomes a short cross-fade; under `prefers-reduced-transparency` translucent bars become solid.

### Landing page

- Built to the design-taste-frontend skill as a software page in Thai, inside the web app's own stack, with the kit's assets copied into the app's public folder.
- Five sections: hero (an AI chat beside our live canvas, questions appearing), logic check (a Condition gap caught), try and publish (the readiness sheet), respondent on a phone (saved progress, continue later), connect (MCP URL and Google sign-in).
- Pictures are our own product UI as live HTML, never stock photographs. The palette is our own tokens, passed in through the skill's brand command rather than dealt.

### Respondent page

- Remains one scrolling page. Colours still come from each Form's theme; layout, spacing, type and motion change. A thin fixed progress bar; a quiet saved status; "ทำต่อภายหลัง" opens a sheet with the continue link.
- The respondent page uses the Plex type family. This reverses the MVP spec's exclusion of a Thai font.
- Respondent copy written into the Form by the AI is shown as written; the page's own fixed strings (saved, continue later, errors) follow the Form's language where the schema knows it, otherwise Thai.

## Testing Decisions

- A good test drives a module through its public interface and asserts on what a caller sees: returned Issues and their codes and params, HTTP responses, events emitted, stored rows as the API returns them. It never asserts on internal helpers or call counts, and survives a refactor that keeps behaviour.
- **Seam A, the engine's public interface** (existing). Tests cover: every Issue carries `params` sufficient to rebuild its message; the Thai Condition rendering walk turns representative Conditions (comparisons, `&&`, `||`, `!`, `in`, `has()`) into the expected token list and falls back for anything else. Prior art: the engine's `validate`, `conditions` and `operations` test files.
- **Seam B, the server's HTTP boundary** (existing, in-process request handler against real Postgres and RustFS). Tests cover: activity entries and Revisions stored with codes, params and operations and linked to each other; structured blockers from the readiness endpoint and from a refused publish; the merged history endpoint order and the published marker; the Forms list fields (live Version, Response count, latest activity); the single-Response endpoint's order, labels and files; the workspace event stream emitting on Form creation, Draft change, publish and Response submit, and isolation between two workspaces; MCP tool output still carrying English messages. Prior art: the server's `preview`, `publish`, `responses`, `forms-api` and `mcp-authoring` test files.
- **One new web-side check**: every code the engine and server can emit has a Thai entry in the message catalogue. It catches an untranslated code before the admin sees English. This is the only new seam.
- No automated browser tests. Each UI ticket is checked by eye in a real browser at 390, 768 and 1440 wide, in light and dark modes, before it closes. The landing page must also pass the design-taste-frontend gate.

## Out of Scope

- Any new admin capability: editing questions, theme, logo crop, welcome or ending cards by hand; Response filters, search, charts or summaries; deleting Responses; duplicating Forms; templates.
- Any new respondent capability, including one-question-per-page and multiple endings.
- English or bilingual admin UI and an i18n switch.
- Renaming the product.
- Playwright or other automated browser tests.
- Data migration from the current database.
- Everything the MVP spec lists as out of scope, except the Thai font, which this spec brings in.

## Further Notes

- Terms follow `GLOSSARY.md`, which now gives the Thai word for each term. Structured messages follow ADR 0003.
- The structured-messages work touches the engine, the server and the database together and is the largest piece; the UI pages depend on it for Thai text but can be built against the fallback English first.
- The main use of the Form home is a window about half a screen wide beside the AI chat; design and check that width first.
- The landing page is the only page built to design-taste-frontend; every other page follows apple-design.
