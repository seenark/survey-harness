---
handle: pattern/evidence-per-option
kind: pattern
summary: Ask for a file or link as evidence under an answer, only when the answer calls for it.
---

# Evidence per answer

Choice, then an upload that appears only for the answers that need proof:

```json
[
  {
    "type": "single_choice",
    "id": "q_policy",
    "title": "Do you have a written policy?",
    "required": true,
    "options": [
      { "value": "yes", "label": "Yes" },
      { "value": "partial", "label": "Partly" },
      { "value": "no", "label": "No" }
    ]
  },
  {
    "type": "file_upload",
    "id": "q_policy_file",
    "title": "Attach the policy",
    "show_if": "q_policy != 'no'",
    "required_if": "q_policy == 'yes'",
    "allowedTypes": [".pdf", "image/png", "image/jpeg"],
    "maxSizeMb": 10,
    "maxFiles": 2
  },
  { "type": "url", "id": "q_policy_url", "title": "Or give a link", "show_if": "q_policy != 'no'" }
]
```

- Repeat per question with the id scheme q_x, q_x_file.
- file_upload limits: maxSizeMb up to 25, maxFiles 1-10, all required fields.
- A long note: add long_text `q_x_note` with show_if on the same Condition.
- Tests: one with answer yes (file required), one no (file hidden).
