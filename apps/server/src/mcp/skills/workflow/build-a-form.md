---
handle: workflow/build-a-form
kind: workflow
summary: Build a Form step by step: pin down vague words, write tests from the admin's words, build, check.
---

# Build a Form

1. Read the admin's words. Ask about vague terms ("older customers", "big company", "serious", "optional") before building. One short question batch, not an interview.
2. Write Test cases FIRST from their words. "If under 18, skip the car questions" becomes a test: answers q_age 15, expect hidden q_car. Save with manage_tests.
3. create_form (new) or get_form (existing) to see the outline. Use `ids` for full JSON of what you edit.
4. Build with edit_form. Sections first, then items inside them. Use reference/items for shapes, reference/questions to pick types.
   - Name ids by meaning: q_has_car, s_vehicle, not q_1.
   - Put each question the Condition reads BEFORE the question it controls.
   - Use required_if, not required, for conditional questions.
5. Read the response: Issue delta and readiness. Fix every error at once with one edit_form batch.
6. Run tests (manage_tests with run). A failure means the Form or the test is wrong; decide from the admin's words, not from convenience.
7. Cover optional polish with workflow/before-publish.

## Habits

- Language: set `language` to match the audience and write titles in the admin's language.
- Do not invent business content. Ask or leave it out.
- After a failing op, the response names the op index and a Skill handle. Read it, fix, resend the whole batch (batches apply all or nothing).
- Use rows only for short related fields; Groups to introduce a topic.
- Prefer few clear questions over long ones. Many questions: workflow/large-forms.
