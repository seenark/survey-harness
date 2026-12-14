---
handle: reference/testing
kind: reference
summary: Test cases: shape, expectations, answer shapes, coverage of Conditions.
---

# Test cases

Used with manage_tests `{formId, upsert:[...], delete?, run?}`.

`{"name":"adult with car","answers":{"q_age":30,"q_has_car":"yes"},"expect":{"visible":["q_car_brand"],"hidden":["q_bus"],"required":["q_age","q_has_car","q_car_brand"],"options":{"q_car_brand":["a","b"]},"invalid":[]}}`

## expect (all optional)

- visible: each listed question is visible.
- hidden: each listed question is hidden.
- required: EXACTLY these visible questions are required. List them all, or omit the key.
- options: per question, EXACTLY these option values are visible.
- invalid: EXACTLY these questions fail a Validation rule. `[]` asserts none fail.

## Answers

string for text and choice, number for numbers, array for multi_choice, matrix object `{row:"col"}`, boolean for consent. Questions you leave out are unanswered.

## Result

Per test pass/fail with a diff (expected vs actual). Also `uncoveredConditions`: each Condition no test made true at least once and false at least once, with missing "true" or "false".

## Run

simulate `{formId, answers}` gives the same picture for one answer set: visible items and options, required, failedRules.

Test names are unique; upserting a name replaces it.
