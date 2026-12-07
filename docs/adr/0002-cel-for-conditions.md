# Conditions are CEL strings, parsed by @marcbachmann/cel-js

Every condition in a form (`show_if`, `required_if`, option filters, piping, options from earlier answers, repeating groups) is a string in a restricted subset of Google's Common Expression Language, for example `q_rating <= 2 && q_fuel == 'ev'`. We parse and evaluate it with `@marcbachmann/cel-js` (MIT, no dependencies). The engine walks its AST for the static checks and path exploration, so the allowed subset is limited to comparisons, `&&`, `||`, `!`, `in`, literals and question IDs.

## Considered options

- **A JSON condition tree validated by Zod** (the Formbricks approach). No parser at all, but verbose for nested and/or, and the preview must translate it before a person can read it.
- **Our own string DSL** (the SurveyJS approach). Same readability as CEL, but we would own the parser forever.
- **JSONLogic.** `json-logic-js` has not been updated since 2024, and its output is hard for both the AI and people to read.
- **Plain JavaScript, TypeScript or Python.** Rejected: arbitrary code cannot be analysed for cycles, unreachable questions or condition gaps, and running AI-written code in respondents' browsers is an XSS risk.

## Consequences

- CEL integers are `BigInt`; comparisons between them and JavaScript numbers work, but the engine must not `JSON.stringify` a raw AST.
- Parse errors carry character positions, which the MCP tools turn into `suggested_fix` hints.
- CEL has implementations in Go, Java, Python and Rust if another runtime ever needs to evaluate forms.
