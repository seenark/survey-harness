# Spec: Form model, rich content and large Forms

## Problem Statement

Real organisations build long, structured questionnaires. A representative example is a government digital-readiness assessment of about 900 items: ten parts, instructions at the top of each part, sub-headings inside parts, questions nested four or five levels deep, evidence uploads under most answers, numbers that must not exceed another answer, totals that must equal the sum of other answers, postcodes and phone numbers with fixed formats, decimals, URLs and long notes with links and emphasis.

coforms today can express the choice questions, nesting, uploads and show-if logic of such a Form, but not the rest:

- There is nowhere to put instructions or sub-headings that nobody answers, so authors fake them as questions.
- Text is plain: no bold, lists or clickable links in titles, descriptions or the welcome and ending cards.
- An answer cannot be checked against another answer, a pattern or a custom message.
- Numbers are whole or not, never "two decimal places"; there is no URL question and no placeholder.
- A 900-item Form is one endless page, its logic check gives up past 10,000 combinations, and every path is flagged as too long.
- Building it takes one tool call per question.
- The look is limited: one small logo, no cover, no images in the Form or its choices, no alignment or columns.
- Dropdowns are the browser's own and cannot show a picture beside a choice.
- The date field shows the Gregorian calendar with no way to bound it.
- The admin cannot fix a typo without asking the AI.

## Solution

The Form becomes a richer tree, still one JSON document checked by the engine:

- **Sections** hold **Groups** (headings with optional text and their own Conditions), **Text blocks**, **images**, **rows** of two or three columns, and questions. Groups nest, so questions sit under h1 to h5-style headings.
- Text everywhere a person reads it is a small, safe Markdown subset: bold, italic, inline code, links, lists.
- Questions gain **Validation rules** written in CEL with a message, a `url` type, decimals, placeholders, choice images, a themed date picker with bounds, and prefill from the link.
- A Form can be laid out as one scrolling page or as pages, one Section per page.
- The Form gets a sized logo and an optional cover image, and every image lives in coforms' own storage.
- The engine checks and explores Forms of about 1,000 items.
- The engine suggests features the author has not used, such as a cover.
- The admin can edit text directly on the design canvas.

## User Stories

### Structure and reading

1. As an admin, I want Forms with sub-headings inside a Section, so that a long part reads as an outline.
2. As an admin, I want questions to sit under a heading and be indented with it, so that respondents see which topic a question belongs to.
3. As an admin, I want headings nested up to five levels, so that numbered outlines like 1, 1.1, 1.1.1 can be expressed.
4. As an admin, I want a heading with its questions to be hidden as a whole when a Condition says so, so that an irrelevant topic disappears in one rule.
5. As an admin, I want a whole Section hidden by a Condition, so that respondents skip parts that do not apply to them.
6. As an admin, I want instructions and notes that nobody answers, so that I stop faking them as questions.
7. As an admin, I want a note or warning style for text blocks, so that important instructions stand out in the Form's own colours.
8. As an admin, I want text blocks shown only when a Condition holds, so that instructions follow the respondent's path.
9. As a respondent, I want instructions at the top of each part, so that I know how to answer before I start.

### Rich text

10. As an admin, I want bold and italic in question titles, so that key words stand out.
11. As an admin, I want bulleted and numbered lists in descriptions and text blocks, so that multi-point notes are readable.
12. As an admin, I want links that respondents can tap in descriptions, text blocks and option labels, so that I can point to a reference document.
13. As an admin, I want inline code style for identifiers like a project code, so that they read exactly.
14. As an admin, I want rich text in the welcome and ending cards, so that the start and the thank-you look finished.
15. As a respondent, I want links to open safely in a new tab, so that I do not lose my place in the Form.
16. As an admin, I want rich text my AI wrote that uses unsupported syntax to be reported, so that nothing renders as stray symbols.
17. As an admin, I want links that are not https or mailto reported, so that a respondent is never sent to an unsafe scheme.

### Layout and images

18. As an admin, I want images in the Form with a caption, so that I can show a diagram or an example.
19. As an admin, I want to choose an image's size (small, medium, large, full width), so that it fits its purpose.
20. As an admin, I want to align text blocks, images and headings left, centre or right, so that I can lay out the page.
21. As an admin, I want two or three columns side by side, such as an image beside text or two short questions, so that the page uses its width.
22. As an admin, I want to align the columns' contents to the top, centre or bottom, so that side-by-side items line up.
23. As a respondent on a phone, I want columns to stack, so that nothing is squeezed.
24. As an admin, I want a larger logo and to centre it, so that my brand is prominent.
25. As an admin, I want an optional cover image across the top of the Form, so that the Form looks like my organisation's.
26. As an admin, I want images without alt text reported, so that respondents using screen readers are not left out.
27. As an admin, I want to upload images myself on the Form's settings page, so that I can use pictures I only have on my computer.
28. As an admin, I want my AI to give me an upload link when I say "use this picture", so that I can hand over a file the AI cannot send.
29. As an admin, I want every image kept in coforms' own storage, even when it came from a link, so that the Form never breaks or changes because another site did.
30. As a respondent, I want images to load from the Form's own site, so that other sites do not learn that I opened the Form.

### Choices with images and the dropdown

31. As an admin, I want an optional small picture beside each choice of a single, multi, dropdown or ranking question, so that respondents recognise options by sight.
32. As a respondent, I want the picture on the left and the text on the right, so that the list scans easily.
33. As a respondent, I want dropdowns that show those pictures, so that a long list with images works too.
34. As a respondent, I want to type to search in a long dropdown, so that I find my option quickly.
35. As a respondent on a phone, I want a dropdown to open as a sheet from the bottom, so that it is easy to use with my thumb.
36. As a respondent using a keyboard or screen reader, I want the dropdown to work fully without a mouse, so that I can answer.

### Answer types and checks

37. As an admin, I want a URL question, so that respondents get a URL keyboard and the Responses table shows a link.
38. As an admin, I want to set how many decimal places a number allows, so that percentages like 12.50 are accepted and 12.505 is not.
39. As an admin, I want placeholder text in input fields, so that respondents see an example of the expected answer.
40. As an admin, I want to require that a number does not exceed another answer, so that "IT staff" can never exceed "total staff".
41. As an admin, I want to require that a total equals the sum of other answers, so that breakdowns add up.
42. As an admin, I want to require a pattern such as a five-digit Thai postcode or a 9 to 10 digit phone number, so that answers arrive in a usable format.
43. As an admin, I want my own message when a check fails, so that respondents know how to fix their answer.
44. As an admin, I want checks that refer to a question that comes later, or that compare mismatched types, reported, so that a broken check never reaches respondents.
45. As a respondent, I want a failed check shown under the question with the author's message, so that I can correct it.
46. As a respondent, I want a check that depends on a question I was not shown to not block me, so that I am never stuck on something I cannot fix.
47. As an admin, I want a date question with a calendar that matches the Form's look, so that it feels part of the Form.
48. As a respondent filling a Thai Form, I want the calendar to show Thai month names and Buddhist-era years, so that dates read naturally.
49. As an admin, I want to set the earliest and latest allowed dates, so that respondents cannot pick impossible dates.
50. As an admin, I want a date bound to depend on another answer, through a Validation rule, so that an end date can never precede a start date.

### Pages

51. As an admin, I want to lay a Form out as pages, one Section per page, so that a long Form feels manageable.
52. As a respondent, I want a Next button that checks the current page's required answers and Validation rules before moving on, so that I fix problems while they are in view.
53. As a respondent, I want a Back button, so that I can review earlier pages.
54. As a respondent, I want progress shown as "หน้า n/m" counting only the pages I will see, so that I know how far I am.
55. As a respondent, I want hidden Sections skipped, so that I never land on an empty page.
56. As a respondent, I want my answers saved when I change page, so that nothing is lost between pages.
57. As a respondent, I want to resume on the page where I stopped, so that I do not page through again.
58. As an admin, I want the design canvas to show pages the same way, so that I try what respondents get.

### Prefill

59. As an admin, I want to share a link that fills in some answers, such as a branch code, so that respondents do not retype what I already know.
60. As a respondent, I want prefilled answers to remain editable, so that I can correct them.
61. As an admin, I want a prefill value that does not fit its question ignored, so that a bad link never breaks the Form.

### Large Forms

62. As an admin, I want a Form of about 1,000 items to be checked fully, so that big assessments get the same logic guarantees as small surveys.
63. As an admin, I want path length judged per page when the Form uses pages, so that a long Form split into pages is not flagged as too long.
64. As a respondent, I want a 1,000-item Form to stay responsive on a phone, so that I can finish it.

### Suggestions

65. As an admin, I want coforms to suggest a cover, a logo, or pages for a long single-page Form when I have not used them, so that I learn what is possible.
66. As an admin, I want those suggestions listed under คำแนะนำ in the readiness sheet without blocking publishing, so that they are advice only.

### Editing text by hand

67. As an admin, I want to click a question title, description, option label, text block or Group text on the design canvas and edit it, so that I can fix a typo without asking my AI.
68. As an admin, I want to edit the welcome and ending cards the same way, so that the start and end read right.
69. As an admin, I want a Markdown box with a live preview while I edit, so that I see the result before saving.
70. As an admin, I want each of my text edits recorded as a Revision by me, so that I can see and revert it like an AI edit.
71. As an admin, I want my AI to see my edit the next time it reads the Form, so that it does not undo it.
72. As an admin, I want structure, Conditions and Validation rules to stay with the AI, so that my quick edits cannot break the logic.

## Implementation Decisions

### The Form document

- The engine's Zod schema stays the single source of truth; `schemaVersion` stays `1`, redefined, because the database is reset by the rename spec.
- A Form has `title`, `layout` (`scroll` default, or `paged`), `sections[]`, `theme`, optional `logo`, optional `cover`, optional `welcome`, optional `ending`, and `images[]` (the Form's image library, see below).
- A Section is `{ id: s_*, title, show_if?, items[] }`.
- An item is one of five kinds, discriminated by `kind`:
  - **question** (existing question types, IDs `q_*`)
  - **group** `{ id: g_*, title, body?, show_if?, align?, items[] }`
  - **text** `{ id: t_*, body, style: plain | note | warning, show_if?, align? }`
  - **image** `{ id: i_*, fileId, alt, caption?, size: small | medium | large | full, align?, show_if? }`
  - **row** `{ id: r_*, columns: 2..3 item lists, widths: equal | 1:2 | 2:1, valign: top | center | bottom, show_if? }`
- Nesting:
  - Groups nest, with a maximum depth of five.
  - Questions keep their child questions.
  - A row's columns hold questions, text and images, but not groups or rows.
- Heading levels are derived from depth: the Form title is the page heading, a Section title is the next level, and each Group level goes one deeper. Authors never pick a level, so the outline cannot skip levels.
- `align` is `start | center | end`, default `start`. Questions are always start-aligned.
- Groups, text blocks, images and rows have IDs so that operations, comments and highlighting can target them. They are never readable in CEL, never appear in Responses, the Responses table, exports or `cleanSubmission`, and have no Test case expectations other than visibility.
- Hiding cascades: a hidden Section, Group or row hides everything inside it, the same way a hidden question hides its children today.

### Questions

- New type `url`: an absolute `https` or `http` URL.
- Number: `integer` is replaced by `decimals` (0 or more; 0 means whole numbers). There is no field that duplicates it.
- `placeholder` on `text`, `long_text`, `number`, `email`, `phone` and `url`.
- Date and time: `datetime` keeps its modes and gains `minDate` and `maxDate` (fixed ISO dates). A bound that depends on another answer is a Validation rule.
- Options of `single_choice`, `multi_choice`, `dropdown` and `ranking` gain an optional `image` (a Form image ID). Options always keep their text label; the image is decorative. `matrix` rows and columns do not take images.
- `validations: [{ rule, message }]` on any question; see ADR 0004.
- `prefill_from_url: true` lets a link parameter fill the question; see Prefill.

### Rich text (ADR 0005)

- Fields holding block Markdown: Group `body`, text block `body`, question `description`, `welcome.body`, `ending.body`.
- Fields holding inline Markdown only: Form, Section, Group and question titles, option labels, image captions, welcome and ending titles.
- The allowed subset is bold, italic, inline code, links (`https`, `mailto`), bullet and numbered lists, and hard line breaks. Headings, raw HTML, images, tables, block quotes and code fences are refused.
- The engine owns the parse and the check, using a CommonMark parser library with an allowlist; it exposes a function that turns a Markdown string into a small typed tree, and a function that strips it to plain text. The web renders the tree into React elements and never injects HTML. Links open in a new tab with `rel="noopener noreferrer"`.
- Plain-text consumers use the strip function: CSV and Excel headers, the Thai Condition overlay, MCP outlines and activity lines.

### Images

- A Form image is an uploaded file owned by the Form: `{ id, fileId, width, height, alt? }`, listed in the document's `images[]` so that Versions carry exactly the images they reference.
- Images enter in two ways:
  - The server fetches a URL with the existing hardened logo fetch: public addresses only, each redirect re-checked, ports 80 and 443, a time limit.
  - The admin uploads on the Form's ตั้งค่า page, in a new "รูปภาพของฟอร์ม" section that lists, uploads and removes images.
- PNG, JPEG and WebP only, with a raised size cap of 5 MB. Images are never hotlinked.
- `logo` becomes `{ image, size: small | medium | large, align: start | center }`. `cover` is `{ image, alt, height: short | tall }`, full width above the logo, with no focal point or overlap.
- Images are served from a public path by image ID with long cache headers. The orphan-file cleanup job keeps every file referenced by the Draft, any Revision or any Version.
- Removing an image that the Draft still references is refused with the referencing item IDs.

### Validation rules (ADR 0004)

- Rules are CEL. Besides the Condition subset they allow arithmetic `+ - * /`, `size()`, `matches()` (RE2 syntax), and `max()`/`min()` over numbers.
- `this` is not used: a rule names its own question by its ID, so the same rule text can be read anywhere.
- A rule runs when its question is visible and answered. A rule that reads another question that is unset (hidden or unanswered) passes, so a respondent is never blocked by something they cannot see. A rule that evaluates to false fails with its `message`.
- Static checks report:
  - `validation_syntax`
  - `validation_type_mismatch`
  - `validation_forward_reference`, for a rule that reads a question after its own (a total may read earlier parts; a part cannot read a later total, so authors place the total after its parts)
  - `condition_unknown_question`, reused for unknown IDs
- `simulate` returns failed rules per question for the given answers; Test cases may expect failures with `expect.invalid: [questionId]`.
- `cleanSubmission` rejects a submission whose visible answers fail any rule, returning the failing question IDs and messages.

### Pages

- In `paged` layout each visible Section is a page. Navigation is linear, with no goto; hidden Sections are skipped.
- Next validates the current page (required, `required_if`, answer types, Validation rules) client-side with the engine; the server still re-checks the whole submission on submit.
- The Partial response stores the current Section ID and is saved on every page change as well as during typing; resume opens that Section.
- The progress bar becomes "หน้า n/m" over visible Sections in paged layout, and stays the thin bar in scroll layout.
- Section-level `show_if` follows the normal reference rules: it may read only questions in earlier Sections.

### Prefill from the link

- A question with `prefill_from_url: true` reads the link parameter named by its ID (`?q_branch=bkk`, `?q_tags=a,b` for multi choice).
- Values are checked with the engine's answer schema for that question; a value that does not fit, or that names a hidden option, is ignored without an error.
- Prefilled answers are ordinary answers the respondent can change; they seed a new Partial response only, never an existing one being resumed.

### The dropdown and the date picker

- Every `dropdown` renders as a coforms listbox built on the shared UI package, not the native select. It has type-ahead, a search box above about 10 options, a bottom sheet on phones, full keyboard support, the WAI-ARIA listbox pattern, and option images.
- Choice lists (radio and checkbox) show the option image at about 48 px left of the label. There is no card or grid layout yet.
- The date picker is a coforms component. It shows Thai month names and Buddhist-era years when the Form's language is Thai, Gregorian otherwise, honours `minDate` and `maxDate`, and stores ISO dates. Time input stays the native control on phones.

### Large Forms

- Path exploration splits the Form into independent components: questions connected through Condition or Validation rule references. Each component is explored on its own, so a Form of hundreds of unrelated show-if pairs stays far below the combination cap. `exploration_capped` remains for a single component that exceeds the cap.
- `path_too_long` counts visible questions per page in paged layout and per Form in scroll layout, keeps its threshold of 30, and becomes a suggestion rather than a warning.
- Target: `validate`, `simulate` and `runTests` on a fixture of about 1,000 items complete fast enough for the MCP write loop and the live canvas. A representative assessment-shaped fixture is added to the engine tests.
- The renderer renders only the current page in paged layout, and must stay responsive on a mid-range phone at about 1,000 items in scroll layout. This is checked by hand.

### Batch authoring operations

- The engine's operation set becomes:
  - `add_item`, `update_item` (patch; `null` removes a field; the type of a question can change), `move_item`, `delete_item` (with `force`)
  - `rename_id` (questions, items, Sections and option values)
  - `set_condition` (`show_if` or `required_if` on an item, Section or option)
  - `set_validations`
  - `set_form` (title, layout, theme, logo, cover, welcome, ending)
- The existing per-field operations fold into these.
- `applyOperations(form, ops[])` applies a list atomically: all or nothing, one Revision, one validation pass. A failure reports the index of the failing operation and its error.
- Image library changes are not operations; they go through the images endpoints and are recorded as activity.

### Suggestions

- New suggestion-severity Issue codes:
  - `no_cover`
  - `no_logo`
  - `long_form_not_paged`: scroll layout with more than about 30 questions on a path
- They never block publishing. They appear under คำแนะนำ in the readiness sheet.

### New error and warning codes

- Errors:
  - `rich_text_unsupported`
  - `link_scheme_not_allowed`
  - `image_missing_alt`, for image items and the cover
  - `validation_syntax`
  - `validation_type_mismatch`
  - `validation_forward_reference`
  - `row_column_count`
  - `section_never_visible`
  - `unknown_image`, for a reference to an image not in the Form's library
- Warnings: `group_empty`.
- Every new code, and every new operation type and activity kind, gets Thai text in the web message catalogue (ADR 0003).

### Admin text editing on the canvas

- On the design canvas, titles, descriptions, option labels, Group bodies and titles, text block bodies, image captions, and the welcome and ending cards become editable on click.
- Editing opens a Markdown box with a live preview using the same renderer.
- Saving calls a new admin endpoint that accepts only text-field patches. The server turns each into an `update_item` or `set_form` operation, applies it with the admin as author, records a Revision and activity, and emits the usual live events.
- The endpoint refuses patches to any field other than those text fields.
- Last save wins. If the AI edits the same field in between, the later save replaces it, and both remain in history to revert.
- This lifts, for text only, the redesign spec's rule that the admin does not edit questions by hand.

### Thai copy for review

| Where                    | Text                                       |
| ------------------------ | ------------------------------------------ |
| Paged navigation buttons | "ถัดไป", "ย้อนกลับ"                           |
| Progress                 | "หน้า {n}/{m}"                              |
| Settings section         | "รูปภาพของฟอร์ม"                             |
| Upload button            | "อัปโหลดรูป"                                 |
| Empty library            | "ยังไม่มีรูป อัปโหลดเอง หรือบอก AI ให้ใส่รูปจากลิงก์" |
| Image still in use       | "รูปนี้ยังใช้อยู่ใน {items}"                      |
| Canvas edit hint         | "คลิกเพื่อแก้ข้อความ"                           |
| Edit box buttons         | "บันทึก", "ยกเลิก"                            |
| Edit box preview tab     | "ตัวอย่าง"                                   |
| Dropdown search          | "ค้นหา", "ไม่พบตัวเลือก"                       |
| Calendar                 | "วันนี้", "ล้าง"                               |
| `no_cover`               | "ลองใส่รูปปก ให้ฟอร์มดูเป็นของคุณมากขึ้น"           |
| `no_logo`                | "ยังไม่มีโลโก้"                                |
| `long_form_not_paged`    | "ฟอร์มยาว ลองแบ่งเป็นหน้า ส่วนละหน้า"            |

## Testing Decisions

- A good test drives a module through its public interface and asserts what a caller sees: returned Issues and their codes and params, visibility, failed rules, cleaned submissions, HTTP responses, events, stored rows as the API returns them. It never asserts on internal helpers, and it survives a refactor that keeps behaviour.
- **Seam A, the engine's public interface (existing)**:
  - `parseForm` accepts every new item kind and refuses illegal nesting, depth and column counts.
  - `applyOperations` is atomic and reports the failing index.
  - `validate` raises each new code on a Form that triggers it and not on one that does not.
  - Rich-text parse and strip on representative inputs, including refused syntax and link schemes.
  - `simulate` covers Section, Group and row visibility cascades and failed Validation rules, including the unset-passes rule.
  - `runTests` handles `expect.invalid`.
  - `cleanSubmission` rejects failed rules and drops answers under hidden Sections.
  - Path exploration splits into components and judges path length per page.
  - A generated assessment-shaped Form of about 1,000 items validates without `exploration_capped`.
  - Prior art: the engine's `validate`, `simulate`, `submission`, `operations` and `parse-form` test files.
- **Seam B, the server's HTTP boundary (existing, against real Postgres and RustFS)**:
  - Image fetch and upload into a Form's library, with type and size refusals.
  - Removing an in-use image is refused.
  - Public image serving.
  - The cleanup job keeps referenced images and removes orphans.
  - The admin text-edit endpoint creates an admin Revision, refuses non-text fields, and emits the live event.
  - A Partial response stores and returns the current Section.
  - Prefill is not trusted by the server: submission still re-validates.
  - Prior art: the server's `branding`, `uploads`, `cleanup`, `resume`, `preview` and `publish` test files.
- **The web message catalogue check (existing)** must cover every new code, operation type and activity kind.
- No automated browser tests. The renderer, canvas editing, listbox, date picker, pages, columns and images are checked by eye at 390, 768 and 1440 wide in light and dark modes, with keyboard-only and screen-reader passes on the listbox and date picker.

## Out of Scope

- MCP tool changes; this spec changes the engine operations and the admin endpoints only. The MCP surface is the next spec.
- Members and prefill from a Member's profile (Members spec).
- Repeating groups, prefill from a previous Response, built-in "other, please specify", form-level upload defaults, auto-numbering, a month/year picker.
- Card or grid layouts for choices, tap-to-zoom, images on matrix rows or columns, galleries.
- A workspace-wide image library.
- Per-block spacing, width, colour or font controls.
- Goto or jump logic between pages, one-question-per-page.
- A WYSIWYG editor, admin editing of structure, Conditions or Validation rules, and real-time co-editing.
- A Thai how-to guide for admins.

## Further Notes

- Depends on the rename spec; the code uses `@coforms/*` and `--co-*` names.
- The MCP spec builds its `edit_form` tool on `applyOperations` and its Skills on this model, so this spec must land first.
- Terms follow `GLOSSARY.md` (Section, Group, Text block, Validation rule). Decisions follow ADR 0002 to 0005.
