---
handle: pattern/likert-matrix
kind: pattern
summary: Agreement scale grids: matrix vs a rating per row; what Conditions can read.
---

# Likert grid

```json
{
  "type": "matrix",
  "id": "q_agree",
  "title": "How much do you agree?",
  "required": true,
  "rows": [
    { "value": "clear", "label": "Instructions were clear" },
    { "value": "fast", "label": "Service was fast" }
  ],
  "columns": [
    { "value": "s1", "label": "Disagree" },
    { "value": "s2", "label": "Neutral" },
    { "value": "s3", "label": "Agree" }
  ]
}
```

- Answer shape: `{"clear":"s3","fast":"s2"}`.
- Conditions cannot read matrix cells, only `has(q_agree)`. Need branching on one statement? Use a rating or single_choice for it instead.
- Keep 5 or fewer columns and a similar number of rows to stay readable on phones.
- One scale for the whole form, labelled at both ends. Use a rating (scale 5) when there is one statement.
