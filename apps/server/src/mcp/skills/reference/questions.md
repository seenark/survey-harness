---
handle: reference/questions
kind: reference
summary: Which question type fits, answer shapes for tests and conditions, and type-specific limits.
---

# Choosing question types

| Need                         | Type              | Answer in Conditions and tests      |
| ---------------------------- | ----------------- | ----------------------------------- |
| short free text              | text              | string                              |
| paragraph                    | long_text         | string                              |
| email, phone, link           | email, phone, url | string                              |
| integer, amount, measurement | number            | number                              |
| date, time                   | datetime          | "2026-03-01", "14:30", ISO datetime |
| one of few                   | single_choice     | option value string                 |
| one of many (>10)            | dropdown          | option value string                 |
| several                      | multi_choice      | list of option values               |
| order                        | ranking           | list, in ranked order               |
| 1..N stars                   | rating            | number                              |
| 0..10 recommend              | nps               | number                              |
| grid, one column per row     | matrix            | map {rowValue: columnValue}         |
| tick to agree                | consent           | bool                                |
| drawn signature              | signature         | string                              |
| files                        | file_upload       | list of file ids                    |

## Rules that bite

- Option values: lowercase snake_case, unique per question. Labels are what people read.
- Matrix answers are maps. Conditions may only test `has(q_matrix)`, never read a cell.
- file_upload needs allowedTypes, maxSizeMb (at most 25) and maxFiles (1-10).
- Test answers and simulate answers use the shapes above: numbers as numbers, lists as arrays, matrix as object, consent as boolean.
- Changing a question type: update_item with `patch:{type:"dropdown"}`; null out fields the new type lacks (e.g. `minSelections: null`).
- `required: true` means the respondent must answer it whenever it is shown; hidden questions are never required (see reference/conditions).
- Set `prefill_from_url: true` to fill a question from `?q_id=value` on the public link.
- Set `prefill_from_member: "email"` on an email question, or `"name"` on a text question, to fill it from the signed-in member's profile.
- Titles and option labels are inline Markdown; description is block Markdown (reference/rich_text).

Example, multi-choice limited to two:
`{"type":"multi_choice","id":"q_pick","title":"Pick up to two","options":[{"value":"a","label":"A"},{"value":"b","label":"B"},{"value":"c","label":"C"}],"maxSelections":2}`
