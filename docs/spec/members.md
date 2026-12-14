# Spec: Members

## Problem Statement

Respondents answer coforms Forms anonymously. Once they submit, they have no way to see what they sent. If they had to look up an answer they gave a government assessment, an application or a claim, they would have to remember it or keep their own notes. A respondent who fills in Forms from many businesses has no single place for their own answers. Signing in before answering would scare people away, so it must never be required. Today any Google account that signs in also becomes a Form author with a workspace, which is not what a respondent is.

## Solution

Respondents may become **Members** with a Google account at no point in the flow but their own choice, and are asked only after they submit:

- **Keep a copy.** The ending card offers "keep a copy of this Response". Signing in links that Response to the account.
- **Signed in from the start.** A Member who is already signed in when they start has every Response linked automatically and can resume an unsent Form on any device.
- **คำตอบของฉัน.** One page lists every Response the Member linked, across all Forms and businesses, each readable but never changeable.
- **The admin sees no identity.** The Form's admin never learns which Member sent which Response. A Form that needs a name or email still asks for it as a question, and those questions may be prefilled from the Member's profile.
- **Admins stay allowlisted.** Anyone can become a Member. Only allowlisted emails get a workspace to build Forms and connect AI clients during the MVP.

## User Stories

### Becoming a Member

1. As a respondent, I want to answer any Form without an account, so that answering stays quick.
2. As a respondent, I want to be offered, after I submit, to keep a copy of my Response, so that I decide once I have finished.
3. As a respondent, I want to keep a copy by signing in with Google, so that I do not create another password.
4. As a respondent, I want the Response I just sent linked to my account when I sign in from the ending card, so that it is waiting for me.
5. As a respondent, I want to return to the ending card after signing in with a confirmation that the copy is kept, so that I know it worked.
6. As a respondent, I want to dismiss the offer, so that I can leave without signing in.
7. As a respondent who closes the tab before deciding, I want the offer to stay valid for a while in the same browser, so that I can still keep the copy from "คำตอบของฉัน" when I sign in soon after.
8. As a Member, I want to be told clearly that the business that made the Form will not see who I am, so that I am comfortable signing in.

### Answering as a Member

9. As a Member signed in before I start, I want my Response linked automatically on submit, so that I need not do anything.
10. As a Member, I want my unsent Forms to continue on any device where I am signed in, so that I do not need the continue-later link.
11. As a Member, I want my email and name filled into questions the Form marks as such, so that I do not retype them.
12. As a Member, I want prefilled answers to stay editable, so that I can use another email for this Form.

### คำตอบของฉัน

13. As a Member, I want one page listing every Response I linked, newest first, with the Form's title, the business's logo and the date, so that I can find what I sent.
14. As a Member, I want my unsent Forms listed separately with a continue button, so that I can finish them.
15. As a Member, I want to open a Response and see it laid out like the Form I answered, in that Version's wording, with my answers and files, so that I see exactly what I sent.
16. As a Member, I want the Response to be read-only, so that what I sent stays as I sent it.
17. As a Member, I want to see only Responses I linked, so that nobody else's answers are shown to me.
18. As a Member, I want the page to load more as I scroll, so that a long history stays fast.
19. As a Member with no linked Responses, I want the empty page to explain how copies are kept, so that I know how it fills up.

### Accounts and roles

20. As a visitor, I want to sign in with Google even if I never build Forms, so that I can be a Member.
21. As an allowlisted admin, I want my workspace created on first sign-in as today, so that building Forms is unchanged.
22. As a Member without a workspace, I want the app to show "คำตอบของฉัน" and no Form-building menus, so that I see what is mine.
23. As a Member without a workspace who opens an admin page, I want a clear message that building Forms is not open to my account yet, so that I am not confused by a broken page.
24. As an admin, I want "คำตอบของฉัน" in my account menu too, so that I can see Forms I answered myself.
25. As a Member without a workspace, I want an AI client's sign-in to be refused with a clear reason, so that I know MCP is for Form builders.

### Privacy towards the admin

26. As an admin, I want Responses to look the same whether or not the respondent was a Member, so that I never get identity I did not ask for.
27. As an admin, I want to collect a name or email by asking for it in the Form, so that identity is something the respondent knowingly gives.

## Implementation Decisions

### Accounts

- Members and admins share Better Auth users and Google sign-in.
- Sign-up is open to any Google account. The `ALLOWED_EMAILS` check moves from refusing sign-up to deciding who gets a workspace.
- A workspace is created only for allowlisted emails: on user creation as today, and on sign-in for an allowlisted user without one.
- The admin session helper returns "no workspace" instead of creating one. Every admin API refuses with a dedicated code when there is none. The web shows the "not open yet" message for admin routes.
- OAuth consent for MCP refuses users without a workspace, with an error the client can show.

### Linking Responses

- Response and Partial response gain a nullable member user ID. It is never exposed through any admin API, the Responses table, exports, events or MCP.
- Starting a Form while signed in sets the member ID on the new Partial response.
- A signed-in Member who opens a Form they have a Partial response for resumes it, whatever the browser's stored token.
- Submitting returns, besides today's result, a random **claim token**. Its hash is stored on the Response and it expires after 7 days. The browser keeps it under `coforms:claim:<slug>` in localStorage.
- `POST claim` with the token, signed in, links the Response to the Member once. A claim with an expired, used or wrong token is refused without saying which.
- "คำตอบของฉัน" also offers any unexpired claim tokens found in the browser, so that a respondent who signed in later can still keep the copy.
- Possession of the claim token is the only proof, like the resume token.

### Reading Responses

- A new member API, scoped by the session's user ID and refusing anything not linked to it, offers:
  - paged list of linked Responses, with Form title, the business's logo from the pinned Version, Version number and submitted time
  - list of the Member's Partial responses, with a continue link
  - one Response in the pinned Version's order and labels, with file links
- File access for a Member's own Response goes through a member-scoped signed URL, never the admin file route.
- The Response view reuses the Form renderer in a read-only mode, so it looks like the Form.
- Members cannot delete or change Responses. There is no PDPA deletion request flow in this spec.

### Prefill from the profile

- A question may declare `prefill_from_member: email | name`.
  - `email` is allowed on `email` questions only.
  - `name` is allowed on `text` questions only.
  - Anything else is a validation error, `prefill_member_type_mismatch`.
- On a new Partial response for a signed-in Member, the respondent page fills those questions from the profile.
- These are ordinary editable answers; the server trusts them no more than typed answers.
- If both apply, URL prefill (Form model spec) wins over profile prefill, because the admin chose that link.

### Routes and navigation

- `/me/responses` is "คำตอบของฉัน", and `/me/responses/$id` is one Response.
- The app shell for a user without a workspace shows only "คำตอบของฉัน" and the account menu. Admins see "คำตอบของฉัน" in the account menu.
- The ending card's offer appears on every Form, after submit only. There is no Form setting to hide it or to require sign-in.

### Thai copy for review

| Where                         | Text                                                    |
| ----------------------------- | ------------------------------------------------------- |
| Ending card offer             | "เก็บสำเนาคำตอบนี้ไว้ดูภายหลัง"                               |
| Offer button                  | "เข้าสู่ระบบด้วย Google"                                    |
| Offer note                    | "ผู้สร้างฟอร์มจะไม่รู้ว่าคุณคือใคร"                               |
| After claiming                | "เก็บสำเนาแล้ว ดูได้ที่ คำตอบของฉัน"                           |
| Dismiss                       | "ไม่เป็นไร"                                               |
| Page title                    | "คำตอบของฉัน"                                            |
| Sections                      | "ส่งแล้ว", "ยังไม่ส่ง"                                       |
| Continue                      | "ทำต่อ"                                                  |
| Empty state                   | "ยังไม่มีสำเนาคำตอบ เมื่อส่งฟอร์มแล้วกด เก็บสำเนา คำตอบจะมาอยู่ที่นี่" |
| Read-only notice              | "คำตอบที่ส่งแล้วแก้ไขไม่ได้"                                   |
| Claim from this browser       | "มีคำตอบที่ส่งจากเครื่องนี้ {n} รายการ เก็บสำเนาไหม"             |
| Admin route without workspace | "บัญชีนี้ยังสร้างฟอร์มไม่ได้ ตอนนี้เปิดให้เฉพาะผู้ที่ได้รับเชิญ"            |
| MCP consent without workspace | "บัญชีนี้ยังเชื่อม AI เพื่อสร้างฟอร์มไม่ได้"                         |

## Testing Decisions

- A good test drives the server through its HTTP boundary and asserts what a caller sees: status codes, returned Responses, what an admin API returns, stored rows as the API returns them. It never asserts on internal helpers.
- **Seam B, the server's HTTP boundary (existing, real Postgres and RustFS).** Tests cover:
  - Sign-up of a non-allowlisted Google user succeeds without a workspace, and admin APIs refuse them with the dedicated code.
  - An allowlisted user gets a workspace.
  - Claim with a valid token links once. Expired, reused and wrong tokens are refused alike.
  - A signed-in start links automatically, and cross-device resume works for the Member.
  - The member list, single Response and file access return only the Member's own Responses, never another Member's.
  - Admin Responses, the Responses table, exports, events and MCP results never contain the member ID.
  - Profile prefill fields are refused on the wrong question types.
  - OAuth consent refuses a user without a workspace.
  - Prior art: the server's `public`, `resume`, `responses`, `forms-api` and `clients` test files.
- **Seam A, the engine (existing):** `validate` raises `prefill_member_type_mismatch`.
- The web message catalogue check covers the new codes.
- No automated browser tests. The ending-card offer, sign-in round trip and คำตอบของฉัน pages are checked by eye at 390, 768 and 1440 wide in light and dark modes.

## Out of Scope

- Sign-in methods other than Google (LINE comes later), email or magic links.
- Members-only Forms, or a setting to hide the offer.
- Editing or deleting a Response, and PDPA deletion or export requests.
- Showing Member identity to admins, and member lists for admins.
- Prefill from a previous Response.
- Notifications of any kind.
- Opening Form building to everyone (the allowlist stays for the MVP).

## Further Notes

- Last of four specs. It depends on the rename spec (cookie and storage prefixes), the Form model spec (renderer modes, URL prefill precedence) and the MCP spec (consent page).
- Terms follow `GLOSSARY.md` (Member, Response, Partial response).
