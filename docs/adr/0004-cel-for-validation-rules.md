# Validation rules are CEL too, with a wider subset than Conditions

A Validation rule (`validations: [{ rule, message }]` on a question) checks an answer against fixed bounds, a pattern or other answers, for example `q_it_staff <= q_total_staff` or `q_a + q_b + q_c == q_total`. We write these in CEL, evaluated by `@bufbuild/cel` as in ADR 0002, rather than adding a second rule language or a pile of dedicated fields (`maxFromQuestion`, `sumEquals`, `pattern`, `format`). Validation rules may use arithmetic (`+ - * /`), `size()`, `matches()` and `max()`/`min()`; Conditions (`show_if`, `required_if`, option filters) keep the narrower subset of ADR 0002, so path exploration stays tractable.

## Considered options

- **Dedicated fields per rule kind.** Easy to render in a form UI, but every new need (dynamic maximum, sum, digit count, postcode) becomes a schema field, and they overlap.
- **Regex only.** Covers formats but not bounds or sums across questions.

## Consequences

- The engine checks Validation rules statically like Conditions: syntax, types, references to unknown or later questions (`validation_syntax`, `validation_type_mismatch`, `validation_forward_reference`).
- Format presets such as a Thai postcode are recipes in a Skill, not schema fields.
- The respondent sees the rule's `message`, written by the Form's author in the Form's language.
