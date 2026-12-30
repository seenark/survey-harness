# Spec: Quality pass (respondent errors, lost answers, misplaced UI, bugs and fuzzing)

## Problem Statement

Respondents lose answers. A slow connection lets an older save overwrite a newer one while the page says "บันทึกแล้ว". Text typed just before closing the tab is gone. A broken continue-later link wipes the browser's own unsent answers. A Member who answers on two devices can overwrite everything they entered.

Respondents also cannot see what they did wrong where they did it. Leaving a field whose answer breaks a Validation rule scrolls the page to a summary at the top. Other mistakes are only reported after pressing the button. Fixing one answer clears the errors of all the others.

Admins meet dead ends and wrong results. Correct Forms are refused because a question is reported as never visible when it can be shown. The welcome card is edited below the submit button. Two pages disagree about which AI clients work. A drawn signature cannot be viewed.

These bugs were found by hand. Nothing in the project looks for the next ones.

## Solution

The work has three parts, each useful on its own:

- **Part A, answering a Form.** Errors appear under the field they belong to, at the moment they help. Answers survive slow networks, closed tabs, broken links and a second device.
- **Part B, building a Form.** Every bug found in the hunt is fixed, and UI, layout, text and leftover code move to where they belong.
- **Part C, fuzzing.** Generated Forms, edits and requests check six rules on every test run, with a longer run before a deploy.

## User Stories

### Part A: errors where the respondent is

1. As a respondent, I want an error shown directly under the field it belongs to, so that I do not look elsewhere to learn what is wrong.
2. As a respondent, I want no error summary at the top of the Form, so that the page never pulls me away from what I am filling in.
3. As a respondent, I want an answer checked when I leave its field, so that I learn about a mistake while I still remember it.
4. As a respondent, I want no error while I type an answer for the first time, so that I am not told off halfway through a word.
5. As a respondent, I want a field that shows an error to be checked on every change, so that the error goes away as soon as the answer is right.
6. As a respondent, I want an empty required field to be reported only when I press "ถัดไป" or "ส่งคำตอบ", so that moving through the Form does not raise errors.
7. As a respondent, I want fixing one answer to leave the other errors in place, so that I still see what remains.
8. As a respondent, I want pressing "ถัดไป" or "ส่งคำตอบ" with errors to take me to the first one and focus its field, so that I can fix it at once.
9. As a respondent, I want a short count beside the button of how many questions need checking, so that I know how much is left.
10. As a respondent, I want an error on another page to open that page at the question, so that I am not stuck on a page that looks correct.
11. As a respondent using a screen reader, I want each error tied to its field and the count announced, so that I get the same information.
12. As an admin trying a Form on the canvas, I want errors to behave as they do for respondents, so that I see the real experience.

### Part A: answers that are not lost

13. As a respondent on a slow connection, I want a newer answer never to be overwritten by an older save, so that my last change counts.
14. As a respondent, I want "บันทึกแล้ว" shown only when everything on screen is saved, so that I can trust it.
15. As a respondent, I want what I typed just before closing the tab to be there when I return in the same browser, so that a slip costs nothing.
16. As a respondent whose connection drops, I want saving to resume by itself when it returns, so that I do not need to type again to trigger it.
17. As a respondent, I want my unsent answers kept when the saved copy cannot be loaded for a moment, with a way to try again, so that a server problem does not cost me my answers.
18. As a respondent who opens a broken or expired continue-later link, I want to be told the link does not work and keep my own unsent answers, so that a bad link does no harm.
19. As a respondent who opens a continue-later link, I want the answers, uploaded files and page of the original, so that I really continue where I stopped.
20. As a respondent who opens the same continue-later link again on the same browser, I want my own later progress, so that I do not go back to the older copy.
21. As a respondent who shares a continue-later link, I want to be warned that whoever has it can see my answers and files, so that I share it knowingly.
22. As a respondent, I want deleting a file or submitting from one copy to leave the other copy's files alone, so that copies do not damage each other.
23. As a Member answering on two devices, I want what I add on either device kept, so that switching devices does not overwrite my answers.
24. As a respondent, I want "หมดอายุ" shown only when my answers did expire, so that the message is true.
25. As a respondent whose upload fails, I want to try again at once, so that a dropped connection does not use up my file limit.
26. As a respondent, I want text with invisible broken characters saved without them, so that pasting from another program does not stop me.
27. As a respondent, I want a signature the Form accepts to also be saved, and a clear message if my answers are too large, so that I know what to do.

### Part A: fields that behave

28. As a respondent, I want to clear an optional dropdown or matrix, so that I can take back an answer.
29. As a respondent, I want an option that is no longer shown to stop counting as selected, so that I never face an error about something I cannot see.
30. As a respondent who picks a date but no time, I want the time left empty and a message asking for it, so that I do not submit midnight by accident.
31. As a respondent on an English Form, I want every fixed text in English, including hints, buttons, saving, resuming and the ending, so that I can complete it.
32. As an admin, I want a required matrix to be refused until every row is answered, whatever the rows are called, so that required means required.

### Part B: authoring and publishing

33. As an admin, I want a question reported as never visible to block publishing only when that is certain, so that a correct Form can be published.
34. As an admin, I want a warning when the check found no answers that show a question but cannot be certain, so that I can look for myself.
35. As an admin, I want renaming a question or an option value to update every Validation rule that reads it, so that rules keep working.
36. As an admin, I want deleting a question that a Validation rule reads to be refused or to remove that rule explicitly, as with Conditions, so that no rule is left broken.
37. As an admin, I want comments and Test cases to follow a renamed question, so that feedback and tests keep their meaning.
38. As an admin, I want a title or label of only spaces refused, so that respondents never meet a question with no name.
39. As an admin, I want what goes live to be exactly the Draft that passed the checks, so that an AI edit at the same moment cannot slip through.
40. As an admin whose Draft equals the live Version again, I want to see that there is nothing to publish, so that I am not offered a publish that does nothing.
41. As an admin who saves a text the AI changed meanwhile, I want to see both texts and choose, so that neither is lost silently.
42. As an admin who opened a text and changed nothing, I want the AI's newer text kept, so that closing the editor undoes nothing.
43. As an admin renaming an option, I want options the AI added at the same moment kept, so that my edit changes only the label.
44. As an admin, I want my AI told about the Form title, welcome, ending and reverts I changed by hand, so that it does not undo them.
45. As an admin who reverts past a rename of a published question, I want the published id kept, so that its answers stay in one column.
46. As an admin saving a Test case under a name that exists, I want to be asked before it is replaced, so that I do not lose a case.
47. As an admin, I want to try a Form with a file question on the canvas without uploading anything, so that I can submit a Test response.
48. As an admin, I want failed and finished actions reported where I acted, including inside an open sheet, so that I know what happened.
49. As an admin, I want the canvas and lists to reconnect after a server restart, so that I do not work on stale content.

### Part B: results

50. As an admin, I want to see a drawn signature in a Response, so that I can read what was signed.
51. As an admin, I want the Responses page current each time I open it, so that the count is right.
52. As an admin, I want loading more Responses never to repeat a row or shift columns, so that the table can be trusted.
53. As an admin, I want negative numbers and plain phone numbers exported as they were entered, so that I can use the file directly.
54. As an admin, I want text that a spreadsheet could run as a formula still guarded, so that a respondent cannot attack me through an export.
55. As an admin, I want yes, no and signature shown in Thai on screen, so that the page is in one language.
56. As a Member, I want "ลองใหม่" on a Response to load it again, so that a short failure does not block me.

### Part B: things in the right place

57. As an admin, I want the welcome card edited above the Form and the ending card below it, so that the canvas has the respondent's order.
58. As an admin, I want settings to send me to the canvas to edit the welcome and ending text, so that the hint matches what the app can do.
59. As an admin, I want the Form header lined up with the content below it, so that the page reads as one layout.
60. As an admin, I want the required mark beside the question title on the canvas, as respondents see it.
61. As an admin, I want one heading on the connections page, matching its name in the menu.
62. As a visitor, I want the landing page to name only AI clients that work, so that I am not misled.
63. As an admin, I want images and logos up to the 5 MB the page promises accepted, so that the limit is true.
64. As an admin, I want server errors in Thai, so that I can act on them.
65. As an admin, I want the Forms list to show the current title, so that I recognise my Form.
66. As an admin, I want history to name questions, including deleted ones, and to list each event once, so that I can read it.
67. As a developer, I want code named after what it does, limits declared once and unused code gone, so that I find things where I expect them.

### Part C: fuzzing

68. As a developer, I want a short fuzz run inside the normal test command, so that common breaks are caught with no extra step.
69. As a developer, I want a longer run with its own command and an adjustable duration, so that I can search deeper before a deploy.
70. As a developer, I want a failure to print its seed and the smallest failing case, so that I can reproduce it.
71. As a developer, I want each failure kept as a permanent test, so that it cannot return.
72. As an operator, I want no request to cause a 500 or reveal internal details, so that bad input is harmless.

## Implementation Decisions

### Part A: errors

- The top summary is removed from the shared Form renderer, so respondents and the canvas change together.
- The renderer holds an error state per question. A question starts quiet and is checked when focus leaves it, if it has an answer. Once it shows an error, it is checked on every change. Pressing "ถัดไป" checks the current page and pressing "ส่งคำตอบ" checks the whole Form, including empty required questions.
- A Validation rule can read other questions. Its error shows under the question that owns the rule, and is re-checked when any question it reads changes. It first appears only after its own question was left or a button was pressed.
- Server refusals use the same per-question state. Editing a question clears only that question's server refusal.
- On a blocked press the page scrolls to the first question with an error, in Form order, and focuses its first control. The count appears beside the button in a polite live region. In paged layout the page holding the first error opens first.
- Groups of inputs (choices, rating, matrix, date with time) are left only when focus leaves the whole question.

### Part A: saving

- The browser sends one save at a time. Changes made during a save go out in the next one. "บันทึกแล้ว" appears only when no change is waiting.
- The browser keeps **unsaved changes** in local storage: the questions changed since the last confirmed save, with their values, and the current Section. An entry is removed only when the save that carried it succeeds. This works before the first save too, when no token exists yet.
- On load, unsaved changes are laid over the server's answers and saved. This one rule covers closed tabs, lost connections and a second device.
- If local storage is unavailable, saving to the server continues as today.
- A failed save is retried with increasing delays, and at once when the browser reports it is online again. Leaving the page starts a save without waiting for the delay; the local copy is the guarantee, not that save.
- The stored token is removed only when the server answers `404` or `410` for that same token. Any other failure shows an error with "ลองใหม่" and keeps the token and the unsaved changes.
- `404` and `410` get different messages. Only `410` says the answers expired.
- A signed-in Member whose token was replaced by another device resumes through the Member endpoint, lays their unsaved changes over the returned answers and continues without a prompt.
- The size limit of saved answers rises from 256 KiB to 1 MiB, so one signature at the engine's limit fits beside long text. A `413` shows its own message.

### Part A: continue-later links

- A copy made from a link carries the answers, the current Section and the attached files. Each copied file gets its own file record with a new id, and the copied answers use the new ids.
- Copied records point at the same stored object, so a copy uses no extra storage. The unique constraint on the storage key becomes an ordinary index; this needs a migration. Paths that delete an attached file therefore delete only its record. The existing cleanup job, which already removes old objects that no record points at, deletes the object. A removed file can stay in storage until the next cleanup run, but nobody can reach it through the app.
- This replaces the earlier rule that files stay with the original. MVP story 79 then holds for links too.
- The browser remembers which copy came from which link, by a hash of the link's token. Opening the same link again continues that copy while it exists.
- A signed-in Member who opens a link to their own Partial response continues it directly, without a copy.
- A link that is unknown or expired shows a notice. The browser's own Partial response, if any, opens as usual.

### Part A: uploads and text

- When an upload fails, the browser releases its slot. If the release fails too, it is repeated before the next attempt. A pending upload that was never released holds a slot for 5 minutes instead of an hour.
- NUL characters and unpaired surrogates are removed from every string that enters the server, in public, admin and MCP requests. Valid text in any language, and emoji, are untouched. A path containing such characters is answered `404`.

### Part A: fields

- Dropdown and matrix get the same clear action other optional questions have.
- The engine treats a selected option that is hidden as not selected, for counting, required checks, Conditions, Validation rules and submit. The browser keeps the raw selection, so it returns if the option is shown again before submit. This replaces today's refusal of hidden options.
- A date-and-time answer without a time is saved as the date alone. The engine refuses it on submit with a new code that asks for the time.
- Matrix answers and every other lookup by question id, option value or row value consider only the answer's own keys. `__proto__` is refused as a new id or value.
- Every fixed respondent text lives in the renderer's Thai and English catalogue, and the page's language attribute follows the Form's language.

### Part B: engine

- A never-visible Issue (question or Section) is an error only when the exploration was exhaustive: it was not cut short, and every question it varied was tried with values that stand for all possible answers. Otherwise it is a warning with its own wording. `GLOSSARY.md` is unchanged: only errors block publishing.
- Tried values grow to cover:
  - values between and beyond the literals a number or date is compared with
  - combinations of choices, within the question's selection limits
  - equal, smaller and larger pairs when two questions are compared
- `rename_id` rewrites Validation rules as it rewrites Conditions, for ids and option values. Deleting a question treats its Validation rule readers as it treats Condition readers, including `force`.
- Operations refuse a title or label that is empty after trimming. The check is on edits, not on reading stored documents, so existing Forms still open.
- Reading a Form refuses questions nested deeper than 50 levels instead of overflowing the stack.
- The cache of compiled Conditions gets a size limit.

### Part B: server

- Publishing checks the gate on the locked Draft, inside the transaction that creates the Version.
- "Draft differs from live" compares documents, not Revision numbers, on the Form home and in the Forms list. Publishing a Draft equal to the live Version creates nothing and settles any pending publish request.
- A text edit carries the text the admin started from. The server applies edits to the locked Draft and changes only the named text. If the current text differs from the starting text, it answers `409` with the current text and writes nothing.
- The conflict view shows both texts and offers "ใช้ข้อความของฉัน" and "ใช้ข้อความล่าสุด". Closing an unchanged editor sends no request.
- A rename moves comments and Test cases to the new id or value in the same transaction as the Draft.
- A revert applies the renames recorded after the target Revision to the restored document, for ids and option values that a Version has published. Revisions that recorded no rename details are restored as they are.
- Form-level edits and reverts are recorded so that `get_form` marks them as changed by the admin.
- Saving a Test case from the canvas answers `409` when the name exists, unless the request says to replace it. MCP `manage_tests` keeps replacing by name.
- The Forms list reads the title from the Draft. No data is migrated.
- Responses are paged by a cursor instead of an offset. Each page carries its columns, and the web rebuilds the table when they change.
- Admin-facing refusals carry a code and parameters, following ADR 0003, and the web shows them in Thai.
- Unexpected errors answer `500` with a fixed body that has no internal text; details go to the server log. Out-of-range numbers are refused as invalid input.
- Image and logo uploads accept a 5 MB file plus form overhead, at the proxy and the server. Every other route keeps the 3 MB limit at the proxy.

### Part B: results and exports

- The Response sheet shows a drawn signature as an image. It is never opened as a document of its own, because a signature may be an SVG. The table shows "ลงชื่อแล้ว", and exports keep their text marker.
- The export guard skips values that are exactly a number, and values that are `+` followed by 6 to 15 digits. Everything else starting with a guarded character keeps the guard, and a leading line feed is guarded too.

### Part B: web

- On the canvas, file questions accept local stand-in files. Nothing is uploaded, and the Test response stores stand-in ids.
- Errors and results of canvas actions appear in the sheet or beside the control that started them. Publishing and cancelling report network failures.
- The live connections are recreated when the browser gives up on them.
- History names items from the Revision that recorded the change, shows a revert once and refreshes on every event.
- The welcome card sits above the Form and the ending card below it.
- The Form header, canvas and side panel share one content width.
- The connections page is headed "การเชื่อมต่อ".
- The landing page and its metadata name Claude, ChatGPT and VS Code. Its "ทดสอบ" link is relabelled "เผยแพร่", after the section it opens.
- Inside the app, "แบบฟอร์ม" and "แบบสอบถาม" become "ฟอร์ม", Response counts use "รายการ", and the admin outline calls a Section "ส่วน". Respondents still see "หน้า 1/2". Marketing text on the landing page may keep "แบบฟอร์ม".

### Part B: code in the right place

- Modules left over from the removed preview page are renamed after what they do: readiness, Form live data and the admin Forms API.
- Image limits and types are declared once, in the engine beside the upload limits. The public image address is built in one place. The publish sheet uses the shared copy field.
- UI components with no user, the unused image export and the old public logo route are deleted, after checking that no stored document or live link uses the route.
- Nothing else is restructured.

### Part C: fuzzing

- `fast-check` becomes a development dependency of the engine and the server.
- Two layers are fuzzed: the engine's public interface, and the server's HTTP boundary including MCP. The user interface is not.
- Generators produce valid Forms with nesting, Conditions and Validation rules; batches of operations, valid and invalid; answers, fitting and not; and raw JSON and strings with broken characters, prototype names, extreme numbers and Thai text.
- The six rules:
  1. An accepted edit leaves a Draft that still reads as a Form. A refused edit changes nothing.
  2. After a rename, Conditions and Validation rules give the same results for the same answers.
  3. A question that some answers show is never reported as an error for being never visible.
  4. An accepted submission answers every visible required question and holds no answer of a hidden question.
  5. Saved answers load back equal, except for the removed characters.
  6. No request is answered with a 500 or with internal text.
- `bun run test` includes a short run with a fixed seed, about 10 seconds in total. `bun run fuzz` uses a random seed for 10 minutes by default, with the duration as an option.
- A failure prints the seed and the shrunk case. The developer adds that case as an ordinary test.
- The server layer runs only against the test database and test storage. It refuses to start against any other.

### Thai copy for review

| Where                             | Text                                                     |
| --------------------------------- | -------------------------------------------------------- |
| Count beside the button           | "{n} ข้อที่ต้องตรวจสอบ" (existing)                           |
| Time missing                      | "เลือกเวลาด้วย"                                            |
| Save failed, retrying             | "บันทึกไม่สำเร็จ กำลังลองใหม่"                                 |
| Answers too large                 | "คำตอบมีขนาดใหญ่เกินไป ลองลดข้อความหรือเซ็นใหม่"                |
| Saved answers could not be loaded | "โหลดคำตอบที่บันทึกไว้ไม่สำเร็จ คำตอบของคุณยังอยู่ โปรดลองใหม่"      |
| Saved answers gone, not expired   | "เปิดคำตอบชุดนี้ต่อไม่ได้แล้ว อาจถูกส่งหรือลบไปแล้ว"                 |
| Broken continue-later link        | "ลิงก์ทำต่อภายหลังนี้ใช้ไม่ได้แล้ว"                                |
| Warning on the link sheet         | "ทุกคนที่มีลิงก์จะเห็นคำตอบและไฟล์ของคุณได้ โปรดเก็บลิงก์ไว้เป็นความลับ" |
| Never visible, not certain        | "ยังไม่พบคำตอบที่ทำให้ข้อนี้แสดง ลองตรวจเงื่อนไขอีกครั้ง"             |
| Text conflict                     | "ข้อความนี้ถูกแก้ระหว่างที่คุณแก้อยู่"                               |
| Conflict buttons                  | "ใช้ข้อความของฉัน" / "ใช้ข้อความล่าสุด"                         |
| Test case name exists             | "มีกรณีทดสอบชื่อนี้แล้ว ต้องการแทนที่ไหม"                          |

### Domain docs

- No new terms and no ADR. The choices above are cheap to reverse, apart from the storage key migration, which only relaxes a constraint.
- UX story 82 is amended to name Claude, ChatGPT and VS Code instead of Cursor.
- The README's project structure gains the engine package and the fuzz command.

## Testing Decisions

- A good test drives a public interface and asserts what a caller sees. Each bug gets a test that fails before its fix. Five were found by reading only and must be reproduced first: an edit during publish, comments and Test cases after a rename, revert past a rename, repeated or shifted rows when loading more, and admin changes missing from `get_form`. If one cannot be reproduced, it is dropped and reported.
- **Seam 1, the engine's public interface (existing).** Never-visible severity, renames and deletes with Validation rules, hidden options, missing time, own-key lookups, blank titles, nesting depth, and fuzz rules 1 to 4. Prior art: the `validate`, `operations`, `submission` and `validation-rules` tests.
- **Seam 2, the server's HTTP boundary (existing, real Postgres and storage).** Copies with files and their deletion in either order, upload slots, broken characters, size limits, the publish race, text conflicts, Test case names, cursor paging, export guards, error bodies, and fuzz rules 1, 5 and 6. Prior art: the `resume`, `uploads`, `members` and `public` tests.
- **Seam 3, the web's plain logic (existing style, no browser).** When an error shows, and the save queue with its unsaved changes, are written as plain functions and tested without rendering. Prior art: the `collect-errors` and `messages` tests.
- No automated browser tests. The hunt's steps are repeated by hand in the running app at 390, 768 and 1440 wide, in light and dark modes, including the respondent page at all three widths.

## Out of Scope

- Automated UI fuzzing, continuous integration and browser tests.
- Rate limits on public routes. Today anyone can create unlimited Partial responses. It is a real risk and needs its own decision.
- A time budget for checking very large Forms.
- Keeping a Member's continue-later link working after they resume on another device. Their answers stay available through their account.
- Merging two devices' edits to the same question. The last one saved wins.
- Restyling, new features and restructuring beyond the items above.
- Real Google sign-in, real AI clients and Chrome on Android, which the operator checks by hand.

## Further Notes

- Production needs one database migration and a proxy configuration change for the image limit. Deploying is a separate step that the operator starts.
- Part A comes first, because lost answers cannot be recovered. Part C's engine layer can start at once and will fail on known bugs until they are fixed.
- Terms follow `GLOSSARY.md`.
