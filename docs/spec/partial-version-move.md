# Spec: Moving Partial responses to a newer Version

## Problem Statement

A respondent who starts a Form and comes back later always continues on the Version they started on. That keeps the Form from changing under them (MVP story 80), but it has two costs.

- When the admin publishes a Version that only fixes wording, such as a typo, a clearer question title or a better option label, respondents who are partway through keep seeing the old wording until they submit. The admin has no way to reach them, and the fix only helps people who start after it.
- When the admin publishes a Version that changes the questions, a respondent partway through never learns that a newer Form exists. They submit answers to a Version the admin has already replaced, with no chance to answer the new one.

## Solution

When a respondent resumes a Partial response, coforms compares the Version it is pinned to with the Form's latest Version:

- **Same Version:** nothing changes.
- **Compatible Version:** the Partial response moves to the latest Version silently. The respondent keeps every answer, their page and their files, and sees the new wording.
- **Any other newer Version:** the respondent sees a notice that the Form has a new Version and chooses:
  - **Keep answering the Version they started on.** Nothing changes, and the notice returns the next time they resume.
  - **Start over on the new Version.** After a confirmation that their answers and files will be deleted, the Partial response is discarded and the Form opens fresh on the latest Version, as for someone who has not started.

A Compatible Version is a later Version that changes only how the Form reads and looks. It has the same questions, Sections and Groups in the same order, with the same answer choices, Conditions and Validation rules (see `GLOSSARY.md`).

A Response records the Version it was submitted on, so a Partial response that moved records the newer Version.

## User Stories

### Wording fixes reach respondents partway through

1. As an admin, I want a Version that only fixes wording to reach respondents who already started, so that nobody answers a question with a typo or an unclear title after I fixed it.
2. As an admin, I want changed descriptions, option labels, matrix row and column labels, consent labels, placeholders, Text block bodies and image alt text to count as wording, so that every text fix reaches them.
3. As an admin, I want a changed Validation rule message (with the rule itself unchanged) to count as wording, so that a clearer error message reaches them.
4. As an admin, I want a changed welcome or ending, theme, logo, cover or image library to count as presentation, so that a rebrand reaches respondents partway through.
5. As an admin, I want changed column widths, vertical alignment, image sizes, alignment and Text block styles to count as presentation, so that a layout tidy-up reaches them.
6. As a respondent, I want a wording-only Version to replace the old wording when I come back, without any prompt, so that I am not asked about a change that does not affect my answers.
7. As a respondent, I want every answer, the page I was on and my uploaded files kept when the wording changes, so that I continue exactly where I stopped.
8. As a respondent, I want the wording never to change while my page is open, so that the Form does not shift under me while I read it.

### Changes that affect answers keep my pin

9. As a respondent, I want a Version that adds, removes, moves or retypes a question to leave my Partial response on its Version unless I choose otherwise, so that the Form does not change under me (MVP story 80).
10. As a respondent, I want a Version that changes answer choices, their order, Conditions, required rules, Validation rule expressions, number limits and decimals, date and time modes, rating scales, selection counts, file limits or prefill settings to count as a change that affects answers, so that my saved answers are never judged by rules I did not see.
11. As a respondent, I want a Version that reorders questions, Sections or Groups, or moves an item into or out of a Group, row or Section, to count as a change that affects answers, so that which questions show and which page I am on stay as they were.
12. As an admin, I want any new kind of setting added to Forms in the future to count as a change that affects answers until it is explicitly listed as presentation, so that a new feature never moves respondents by accident.

### Being told about a new Version

13. As a respondent who resumes on an older Version, I want to be told the Form has a new Version, so that I can decide whether to answer the current one.
14. As a respondent, I want to keep answering the Version I started on, so that I do not lose what I have entered.
15. As a respondent, I want to start over on the new Version, so that my Response matches the Form the admin now asks.
16. As a respondent, I want a confirmation before starting over that says my answers and files will be deleted and cannot be recovered, so that I do not lose them by a slip.
17. As a respondent who chose to keep answering, I want the notice to stay away while my page is open, so that it does not interrupt me.
18. As a respondent who chose to keep answering, I want the notice again the next time I resume, so that I can still change my mind.
19. As a respondent who starts over, I want the new Version to open like a fresh start, with its welcome page if it has one, so that I begin at the beginning.
20. As a Member who starts over, I want the new Partial response linked to my account and my profile prefill applied, as when I start any Form signed in, so that nothing about being a Member is lost.
21. As a Member who starts over, I want my old Partial response gone from my unsent Forms, so that I do not see two copies of the same Form.

### Every resume path behaves the same

22. As a respondent who resumes from this browser, I want the comparison to happen, so that a stored token benefits from wording fixes too.
23. As a respondent who resumes from a continue-later link, I want the comparison to happen, so that the link benefits from wording fixes too.
24. As a respondent who opens someone else's continue-later link, I want my own copy to be compared after it is made, so that the shared link's owner is unaffected by my choice.
25. As a Member resuming on another device, I want the comparison to happen, so that cross-device resume behaves like same-device resume.

### What is recorded

26. As an admin, I want a Response from a moved Partial response to record the Version it was submitted on, so that the Responses table and exports show the Version whose rules accepted the answers.
27. As a Member, I want a Response I open in "คำตอบของฉัน" to show the wording of the Version it was submitted on, so that I see the Form as it was when I sent it.
28. As an admin, I want no extra record of which Version a Partial response started on, so that the Responses table stays as it is.

### Comparing with the latest Version only

29. As a respondent pinned to v1 when v2 fixed wording and v3 changed questions, I want to be compared with v3 only, so that I am offered the Form as it is now and never moved to a Version nobody is served any more.

## Implementation Decisions

### Engine: the Compatible Version check

- The engine gains one pure function that takes an older and a newer Form document and answers whether the newer one is a Compatible Version of the older one.
- The check compares the two documents with presentation fields removed and requires everything left to be equal. It does not list the fields that must match. Because of that, a field added to the schema later blocks the move until someone deliberately adds it to the presentation list.
- Presentation fields: titles; descriptions; option, matrix row and column, and consent labels; placeholders; the `message` of each Validation rule; Text block bodies and `style`; image `alt` and `size`; row `widths` and `valign`; item and image `align`; option images; welcome and ending; theme; logo; cover; the image library.
- Everything else must be equal, including:
  - item ids, item types and nesting, and their order within every parent
  - question types; option values and their order
  - `show_if`, `required_if` and `required`; Validation rule expressions
  - number `min`/`max`/`decimals`; datetime `mode`; rating `scale`; selection counts
  - file types and limits; `prefill_from_url` and `prefill_from_member`
- The function is exported from the engine's public interface next to the other document helpers. It uses the existing tree walk, and it compares documents as they are stored, without parsing rich text.

### Server: the repin on resume

- One server step runs whenever a Partial response is loaded for resume. It loads the Form's latest Version and does one of three things:
  - If the pinned Version is the latest, it does nothing.
  - If the latest Version is a Compatible Version of the pinned one, it repins the Partial response to the latest Version. It changes nothing else: answers, the current Section, files, expiry and Member link stay as they are.
  - Otherwise, it reports the latest Version's number to the caller.
- The step runs on every resume path: the public load by token, the Member resume endpoint, and the Member branch of starting a Partial response (which resumes an existing one). Forking a shared link copies the pin as before; the fork is compared when the browser loads it.
- The step does not run on save, upload, file delete or submit. Submit uses whatever Version the Partial response is pinned to at that moment, and the Response records that Version.
- The repin needs no other data changes. Section and question ids, and file rules, are equal under a Compatible Version, so the current Section, saved answers and attached files stay valid.

### Server: API contract

- The public load of a Partial response gains one field, `newerVersionNumber: number | null`. It is the latest Version's number when that Version is newer and not a Compatible Version, and `null` otherwise, including after a repin. `versionNumber` and `document` always describe the Version the Partial response is pinned to after the step.
- The Member resume endpoint and the Member branch of the start endpoint return the repinned Version in their existing `versionNumber` and `document` fields. They do not carry `newerVersionNumber`, because the web always loads the Partial response by token afterwards.
- A new public endpoint discards a Partial response by token. It deletes the Partial response and its file rows in one step. Stored objects go the same way as after submit: the existing cleanup job removes objects that have no row. The endpoint returns `204`, or `404`/`410` for unknown and expired tokens, like the other token endpoints. Discarding is allowed whatever Version the Partial response is on. The web uses it only from the notice.

### Web: the notice and starting over

- After loading a Partial response, the respondent page shows the notice when `newerVersionNumber` is not `null`. Wording, buttons and confirmation are below.
- "Keep answering" closes the notice for as long as the page is open. Nothing is stored, so the notice returns on the next resume.
- "Start over" opens a confirmation. On confirm, the page calls the discard endpoint, forgets the stored token and treats the Form as not started. It shows the latest Version with its welcome page if it has one, and applies Member profile prefill as on any signed-in start. As today, the new Partial response is created on the first answer and pinned to the latest Version. For a Member, the start endpoint finds no existing Partial response and links the new one.
- No change for a silent repin. The page already renders the `versionNumber` and `document` it loads.

### Thai copy for review

| Where                | Text                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------- |
| Notice title         | "ฟอร์มนี้มีเวอร์ชันใหม่"                                                                            |
| Notice body          | "คำตอบที่กรอกไว้เป็นของเวอร์ชันเดิม คุณตอบต่อในเวอร์ชันเดิมได้ หรือเริ่มตอบใหม่ในเวอร์ชันใหม่"                         |
| Keep button          | "ตอบต่อในเวอร์ชันเดิม"                                                                             |
| Start over button    | "เริ่มใหม่ในเวอร์ชันใหม่"                                                                           |
| Confirmation body    | "คำตอบและไฟล์ที่กรอกไว้จะถูกลบ และกู้คืนไม่ได้"                                                        |
| Confirmation confirm | "ลบและเริ่มใหม่"                                                                                  |
| Confirmation cancel  | "ยกเลิก"                                                                                       |

### Domain docs

- `GLOSSARY.md` already defines Compatible Version and the new Partial response rule.
- MVP story 80 is amended to read: "As a respondent, I want the questions to stay the same while I am partway through, even if the admin publishes a new Version, unless the new Version is a Compatible Version or I choose to start over on it, so that the Form does not change under me."
- Members story 15 stays. "That Version" is the Version the Response was submitted on.
- No ADR. The decision is cheap to reverse: no data migrates and the rule lives in one resume step.

## Testing Decisions

- A good test drives a public interface and asserts what a caller sees. For the engine that is a Form document in and a verdict out. For the server it is status codes and response bodies through the HTTP boundary. Tests never assert on internal helpers or stored rows that the API does not expose.
- **Seam A, the engine's public interface (existing).** The Compatible Version check gets one test per rule:
  - Each presentation field may differ.
  - Each answer-affecting field blocks the move: an added, removed or reordered item or option, a changed option value, type, Condition, required rule, Validation rule expression, number limit, mode, scale, selection count, file limit or prefill flag, and an item moved between parents.
  - The car service centre fixture with only its labels rewritten is compatible.
  - Prior art: the engine's `items`, `operations` and `submission` test files.
- **Seam B, the server's HTTP boundary (existing, real Postgres and RustFS).** Tests cover:
  - A Partial response on v1, then v2 publishes wording only, then a load by token. The load returns v2's document, the same answers and Section, and `newerVersionNumber: null`. A submit records v2.
  - A Partial response on v1, then v2 publishes a structural change, then a load by token. The load returns v1 with `newerVersionNumber: 2`. A submit still records v1, which extends the existing "pinned" test.
  - v1, then a wording-only v2, then a structural v3. The load stays on v1 with `newerVersionNumber: 3`.
  - Member resume on another device repins the same way as a load by token.
  - Discard deletes the Partial response: a later load returns `404`. A signed-in start afterwards creates a fresh Partial response on the latest Version, linked to the Member. Unknown and expired tokens are refused.
  - An attached file survives a repin and is still accepted on submit.
  - Prior art: the server's `public`, `resume`, `members` and `uploads` test files.
- No automated browser tests. The notice, the confirmation and the fresh start are checked by eye at 390, 768 and 1440 wide in light and dark modes.

## Out of Scope

- Carrying answers over to an incompatible Version. Starting over always starts empty, apart from Member profile prefill.
- Moving a Partial response while the respondent's page is open, or on save.
- Moving to an intermediate Compatible Version when the latest one is not compatible.
- Remembering that a respondent chose to keep answering.
- Any admin control over moving, such as a publish option to move or not move respondents partway through.
- Telling the admin how many Partial responses moved or started over.
- Test responses, which belong to the Draft and are discarded on publish.

## Further Notes

- Depends on nothing outside the current main branch.
- Terms follow `GLOSSARY.md`: Version, Compatible Version, Partial response, Response, Member, Validation rule, Condition.
- A Compatible Version keeps every id and rule, so it can change what a question means only through its wording. The admin owns that risk, and it already applies to new respondents and to the Responses table, which shows current labels.
