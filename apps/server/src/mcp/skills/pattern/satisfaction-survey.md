---
handle: pattern/satisfaction-survey
kind: pattern
summary: Short satisfaction survey: nps or rating, why, follow-up for low scores, optional contact.
---

# Satisfaction survey

1. Rating or nps: `{"type":"nps","id":"q_nps","title":"How likely are you to recommend us?","required":true}`
2. Low score, ask why: `long_text q_why_low`, `show_if: "q_nps <= 6"`, `required_if` the same.
3. High score: `long_text q_why_high`, `show_if: "q_nps >= 9"`, optional.
4. Aspects: one matrix (pattern/likert-matrix) or 3-5 ratings.
5. Open comment: long_text, optional, last.
6. Contact permission: consent `q_contact_ok`, then `email q_email` with `show_if: "q_contact_ok == true"`, `required_if` the same.

Tips

- Keep it under about 10 questions; one page, scroll layout.
- A welcome text with time estimate: `set_form {welcome:{title, body}}`.
- An ending thanks them: `set_form {ending:{title}}`.
- Tests: score 3 (q_why_low visible), 10 (q_why_high visible), 8 (neither).
