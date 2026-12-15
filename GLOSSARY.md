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

**Section**
A titled part of a Form that holds its questions. When the Form is laid out in pages, each Section is one page, and a hidden Section is skipped.
_Thai_: ส่วน
_Avoid_: page (as a separate thing)

**Group**
A heading inside a Section with the questions and text under it. A Group can hold smaller Groups and can be hidden by a Condition, which hides everything inside it.
_Thai_: กลุ่ม
_Avoid_: sub-section

**Text block**
Formatted text in a Form that nobody answers, such as instructions or notes.
_Thai_: บล็อกข้อความ
_Avoid_: text-only question, static question

**Publish**
Turning the Draft into the next Version. Only the admin can publish; an AI client can only request it.
_Thai_: เผยแพร่

**Skill**
A guide built into coforms that an AI client reads before and while building a Form: how the Form is described, the steps to work in, and common Form patterns. Only the user's own request ranks above a Skill.
_Thai_: สกิล
_Avoid_: prompt, help, manual (for this AI-facing guide)

**Condition**
A rule over earlier answers that decides whether a question or an option is shown, or whether a question is required.
_Thai_: เงื่อนไข

**Validation rule**
A rule a question's answer must meet before it is accepted, with the message the respondent sees when it fails (for example "must not exceed the total staff count"). Unlike a Condition, it never shows or hides anything.
_Thai_: กฎตรวจคำตอบ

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
Answers a respondent has started but not submitted. It is pinned to the Version it started on. When it is resumed, it moves to the latest Version if that is a Compatible Version; otherwise the respondent chooses to keep answering the pinned Version or to start over on the latest one. It expires after 30 days.
_Thai_: คำตอบที่ยังไม่ส่ง

**Compatible Version**
A later Version of the same Form that changes only how the Form reads and looks: the same questions, Sections and Groups in the same order, with the same answer choices, Conditions and Validation rules. A Partial response moves to it without asking the respondent.
_Thai_: เวอร์ชันที่เข้ากันได้

**Test response**
Answers entered by the admin in try mode against the Draft. It never appears among real Responses and is discarded when the Draft is published.
_Thai_: คำตอบทดสอบ

**Member**
A respondent who has a coforms account. A Member can link their Responses to the account and read them later, but never change them. The Form's admin does not see who the Member is.
_Thai_: สมาชิก
_Avoid_: user (alone), customer
