# MCP v2 tool table (phase 1)

Measured with `measure-tools.ts`: o200k tokens of each tool as sent in `tools/list` (compact JSON, SDK 2.5.0). Source: `definitions.ts`. Budget: 5,000.

| Tool              | Use it to                       | Input                                                                                 | Output                                                                                          | Scope | Hints       | Tokens |
| ----------------- | ------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----- | ----------- | ------ |
| `list_forms`      | find Forms in the workspace     | `query?`, `cursor?`, `limit?` (1-100, default 20)                                     | `[{formId, title, live version or none, draftChanged, responses, updatedAt}]`, `nextCursor`     | read  | readOnly    | 115    |
| `create_form`     | start a new Form                | `title`                                                                               | `formId`, design page URL                                                                       | write |             | 90     |
| `get_form`        | read a Form                     | `formId`, `ids?`, `include?` (`images`,`tests`,`theme`)                               | compact outline; full JSON only for `ids`                                                       | read  | readOnly    | 141    |
| `edit_form`       | change a Form                   | `formId`, `ops[]` (`{op, ...}`, `op` in 8 engine types, rest open)                    | changed IDs, Issue delta, readiness counts, Revision number; or failing op index + Skill handle | write |             | 197    |
| `add_image`       | add an image to the library     | `formId`, `url?`, `alt?`                                                              | `imageId`, or upload link without `url`                                                         | write | openWorld   | 118    |
| `read_skill`      | find and read guides            | `query?`, `handle?`                                                                   | `[{handle, kind, summary}]` or one Skill's Markdown                                             | read  | readOnly    | 104    |
| `simulate`        | try answers                     | `formId`, `answers`                                                                   | visible items/options, required, failed rules                                                   | read  | readOnly    | 129    |
| `manage_tests`    | upsert, delete, run Test cases  | `formId`, `upsert?[{name, answers, expect}]`, `delete?[names]`, `run?` (default true) | pass/fail with diffs, uncovered Conditions                                                      | write |             | 218    |
| `check_form`      | see readiness                   | `formId`                                                                              | blockers, errors, warnings, suggestions, Test summary                                           | read  | readOnly    | 98     |
| `feedback`        | read and resolve admin comments | `formId`, `resolve?[{commentId, resolution}]`                                         | open comments with item context                                                                 | write | idempotent  | 138    |
| `revert`          | restore a Revision              | `formId`, `revision`                                                                  | new Revision number, outline delta                                                              | write | destructive | 129    |
| `request_publish` | ask the admin to publish        | `formId`                                                                              | pending state, blockers, confirm-on-page sentence                                               | write | idempotent  | 101    |

Hints not shown are explicit `false` on the wire (readOnly, destructive, idempotent, openWorld), because MCP defaults unset destructive and openWorld to true. `get_form`, `list_forms` etc. are also `idempotent`.

**Total: 1,578 tokens** (budget 5,000). **Server instructions: 80 tokens**, sent once at initialize.

Notes

- `edit_form` is not marked destructive (spec: only `revert`); clients would otherwise confirm every edit.
- The engine contract file names the operation discriminator `type`; the spec and these definitions use `op`. The handler must map one to the other, or the engine and spec must agree.
