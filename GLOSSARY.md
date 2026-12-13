# Glossary

The admin UI is Thai. Each term gives the Thai word the UI uses for it.

## Authoring

**Form**
The lasting identity of a survey. It owns the public link and keeps it across every Version.
_Thai_: ฟอร์ม

**Draft**
The editable copy of a Form. A Form has at most one Draft at a time.
_Thai_: ฉบับร่าง

**Revision**
One recorded change to a Draft, made by the AI or the admin. The admin can revert to any Revision.
_Thai_: การแก้ไข (การแก้ไขครั้งที่ n)

**Version**
An immutable, published snapshot of a Form (v1, v2, ...). The Form's link serves its latest Version. Editing a Form that has Responses never changes an existing Version; the edits go into the Draft and become the next Version when published.
_Thai_: เวอร์ชัน

**Publish**
Turning the Draft into the next Version. Only the admin can publish; an AI client can only request it.
_Thai_: เผยแพร่

**Condition**
A rule over earlier answers that decides whether a question or an option is shown, or whether a question is required.
_Thai_: เงื่อนไข

## Checking

**Test case**
A set of answers paired with the questions expected to be shown, stored on the Draft and run on every change.
_Thai_: กรณีทดสอบ
_Avoid_: test (alone)

**Issue**
A problem the engine finds in a Draft, with a severity of error, warning or suggestion. Only errors block publishing.
_Thai_: ข้อผิดพลาด / คำเตือน / คำแนะนำ

## Responding

**Response**
A submitted set of answers to one Version.
_Thai_: คำตอบ (counted as รายการ). A single question's value is "คำตอบของข้อนี้" when the two must be told apart.
_Avoid_: ผลตอบ

**Partial response**
Answers a respondent has started but not submitted. It is pinned to the Version it started on and expires after 30 days.
_Thai_: คำตอบที่ยังไม่ส่ง

**Test response**
Answers entered by the admin in try mode against the Draft. It never appears among real Responses and is discarded when the Draft is published.
_Thai_: คำตอบทดสอบ
