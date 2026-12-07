# Issue tracker: beads

Issues live in beads (`bd` CLI) in this repo's `.beads/` Dolt database. Issue IDs look like `sh-a3f2dd`. Beads history syncs through the Dolt remote on the GitHub repo (`bd dolt push` / `bd dolt pull`), not through git commits of issue files.

## Conventions

- Specs are markdown files under `docs/spec/`. Each spec has one `epic` issue whose `--spec-id` points at the spec file.
- Tickets are `task` issues created with `--parent <epic-id>`, so `bd children <epic-id>` lists them.
- Blocking edges use native dependencies: `--deps blocked-by:<id>` on create, or `bd dep add`. Never write "Blocked by" in prose.
- Acceptance criteria go in `--acceptance`; the "What to build" text goes in `--description`.
- Triage roles are labels (see `triage-labels.md`). Lifecycle uses beads' built-in statuses (`open`, `in_progress`, `closed`).

## When a skill says "publish to the issue tracker"

`bd create --title "..." --type task --parent <epic> --description "..." --acceptance "..." --labels ready-for-agent --deps blocked-by:<id>`. Create blockers first so their IDs exist.

## When a skill says "fetch the relevant ticket"

`bd show <id>`. Comments: `bd comments <id>`.

## Frontier

`bd ready` lists open issues with no open blockers. Claim with `bd update <id> --status in_progress` before work; finish with `bd close <id>`.
