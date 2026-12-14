---
handle: reference/validations
kind: reference
summary: Validation rules: allowed expression subset, set_validations op, examples, issue codes.
---

# Validation rules

A rule is a CEL boolean that must hold for the answer. Shape: `{rule, message}`. message is shown to the respondent; write it in the Form's language.

`{"type":"set_validations","questionId":"q_total","validations":[{"rule":"q_total == q_a + q_b","message":"Total must equal A plus B"}]}`
Remove: `validations: null`.

## Allowed

Everything in Conditions (reference/conditions) plus `+ - * /`, `size()`, `matches()`, `max()`, `min()` (2 to 6 numbers). All numbers behave as decimals.

- `size(q_text)` counts characters; `size(q_list)` counts items.
- `matches(q_text, '^[0-9]{5}$')` or `q_text.matches('...')`. Pattern is a RE2 regular expression, written as a string literal; an invalid pattern is a validation_syntax error.
- `size()` and `matches()` are the only method-style calls allowed.

## Scope

- A rule may read its own question and EARLIER questions only (validation_forward_reference otherwise). Put a total check on the later question.
- A rule that reads an unanswered question passes. Only a false result fails. Pair with `required` when the answer is mandatory.
- The rule must evaluate to true/false.

## Examples

- At most the other answer: `q_used <= q_total`
- Sum: `q_sum == q_a + q_b + q_c`
- Range via helper: `q_pct >= 0 && q_pct <= 100` (or number min/max fields)
- Text length: `size(q_note) <= 500`

## Issue codes

validation_syntax (message gives line and column), validation_type_mismatch (e.g. comparing text with number, size() of a number), validation_forward_reference, condition_unknown_question.

Test the rule: simulate with answers, read failedRules; or a Test case with `expect.invalid`.
