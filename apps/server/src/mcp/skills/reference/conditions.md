---
handle: reference/conditions
kind: reference
summary: show_if and required_if Conditions: grammar subset, per-type usage, set_condition op, common mistakes.
---

# Conditions

A Condition is a CEL string on `show_if` (question, option, Section, Group, text block, image, row) or `required_if` (question only).

## Allowed

Comparisons `== != < <= > >=`, `&&`, `||`, `!`, `in`, `has()`, literals, question ids. Nothing else: no functions, no method calls, no field access.

| Answer kind           | Write                                  |
| --------------------- | -------------------------------------- |
| choice, text          | `q_x == 'a'`, `q_x != 'a'`             |
| number, rating, nps   | `q_n >= 18`                            |
| multi_choice, ranking | `'a' in q_list` (a list cannot use ==) |
| consent               | `q_ok == true`                         |
| any, answered?        | `has(q_x)`                             |
| matrix                | only `has(q_m)`                        |

Combine: `q_a == 'yes' && (q_n > 3 || 'x' in q_list)`.

## Semantics

- A Condition may read only questions that come EARLIER in the Form.
- Unanswered question: the Condition is false (`&&` and `||` absorb it when the other side decides).
- A hidden item's answer is dropped.

## Ops

`{"type":"set_condition","id":"q_car_brand","field":"show_if","condition":"q_has_car == 'yes'"}`
Option level: `{"type":"set_condition","id":"q_pick","optionValue":"b","field":"show_if","condition":"q_region == 'north'"}`
Remove: `condition: null`. `required_if` works on questions only.

## Required and hidden

`required: true` means "required while shown": a question hidden by its own show_if or by a hidden parent, Group or Section is never required. A follow-up that must be answered whenever it appears is simply `required: true`. Use `required_if` only when requiredness depends on other answers than the ones that show it.

## Issue codes

condition_syntax, condition_unknown_question (message names the nearest id), condition_self_reference, condition_forward_reference (move the question or the reader), condition_type_mismatch, condition_unknown_option, condition_unsupported, condition_cycle, question_never_visible, section_never_visible, no_visible_options (an option set can be empty), condition_gap (no question visible for some answer value).

## Ids and quoting

Use single quotes for strings. Option values in Conditions are the values, not labels.
