---
handle: pattern/known-unknown-number
kind: pattern
summary: A number the respondent may not know: choice first, then the number only when known.
---

# Number that may be unknown

```json
[
  {
    "type": "single_choice",
    "id": "q_staff_known",
    "title": "Do you know your headcount?",
    "required": true,
    "options": [
      { "value": "known", "label": "Yes, I can enter it" },
      { "value": "unknown", "label": "I don't know" }
    ]
  },
  {
    "type": "number",
    "id": "q_staff",
    "title": "Headcount",
    "min": 0,
    "decimals": 0,
    "show_if": "q_staff_known == 'known'",
    "required_if": "q_staff_known == 'known'"
  }
]
```

- Never use 0 or -1 as "unknown"; it pollutes data.
- Sum checks that depend on the number: guard with has(): `!has(q_a) || q_a <= q_total` (a rule passes when a read question is unanswered anyway).
- Tests: known with a value, unknown with q_staff hidden.
