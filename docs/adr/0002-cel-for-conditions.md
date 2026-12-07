# Conditions are CEL strings, evaluated by @bufbuild/cel

Every condition in a form (`show_if`, `required_if`, option filters, piping, options from earlier answers, repeating groups) is a string in a restricted subset of Google's Common Expression Language, for example `q_rating <= 2 && q_fuel == 'ev'`. We parse and evaluate it with `@bufbuild/cel` (Apache-2.0, maintained by Buf, who also depend on it for protovalidate). The engine walks the standard CEL AST (`cel.expr.ParsedExpr`) for the static checks and path exploration, so the allowed subset is limited to comparisons, `&&`, `||`, `!`, `in`, literals and question IDs.

## Considered options

- **`@marcbachmann/cel-js`.** Smaller in the browser (24 KB gzip against 69 KB), but one maintainer, no substantive commits since mid-2026, and its own AST format.
- **`@wawe-inc/cel`.** Active, but the repository was days old when we looked.
- **A JSON condition tree validated by Zod** (the Formbricks approach). No dependency, but verbose for nested and/or, and the preview must translate it before a person can read it.
- **Our own string DSL** (the SurveyJS approach). Same readability as CEL, but we would own the parser forever.
- **JSONLogic.** `json-logic-js` has not been updated since 2024, and its output is hard for both the AI and people to read.
- **Plain JavaScript, TypeScript or Python.** Rejected: arbitrary code cannot be analysed for cycles, unreachable questions or condition gaps, and running AI-written code in respondents' browsers is an XSS risk.

## Consequences

- Stored conditions are standard CEL, not tied to the library. Swapping libraries means rewriting only the engine's AST walk, with no data migration.
- `@bufbuild/cel` returns errors as values rather than throwing them, with `line:column` positions that the MCP tools turn into `suggested_fix` hints.
- CEL integers are `BigInt`; the engine must not `JSON.stringify` a raw AST or a raw result.
