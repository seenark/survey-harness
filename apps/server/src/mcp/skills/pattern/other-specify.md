---
handle: pattern/other-specify
kind: pattern
summary: A choice with an Other option that reveals a required text box.
---

# Other, please specify

```json
[
  {
    "type": "single_choice",
    "id": "q_source",
    "title": "How did you hear about us?",
    "required": true,
    "options": [
      { "value": "friend", "label": "A friend" },
      { "value": "web", "label": "Website" },
      { "value": "other", "label": "Other" }
    ]
  },
  {
    "type": "text",
    "id": "q_source_other",
    "title": "Please specify",
    "show_if": "q_source == 'other'",
    "required_if": "q_source == 'other'"
  }
]
```

- multi_choice: `show_if: "'other' in q_source"`.
- Put the text box right after the choice. Keep the value `other` stable; tests read it.
- Use required_if, not required, since the box can be hidden.
