# Agent guide

The user writes in Thai. Reply in Thai unless they switch.

## Agent skills

### Issue tracker

Tickets live in beads (`bd`), with specs as files under `docs/spec/` linked from an epic. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.

## Deployment

Deployment details (host, paths, ports, domain, manual steps) live in `ssh.md` at the repo root. It is gitignored, so it exists only on the operator's machine. Read it before any deploy.

## Workflow

Work moves through four stages, in this order:

1. **grill**: interview the user until every open decision is settled (skill `grill-with-docs`). Record terms in `GLOSSARY.md` and hard-to-reverse decisions in `docs/adr/` as they settle. Done when the user confirms shared understanding.
2. **to-spec**: turn the settled decisions into a spec under `docs/spec/` (skill `to-spec`). Done when the user approves the spec.
3. **to-tickets**: break the approved spec into tracer-bullet tickets in beads (skill `to-tickets`). Done when the user approves the tickets.
4. **implement**: build one ticket at a time, test-first (skill `tdd`).

Enter a stage only after the user has signed off the one before it. A stage may be skipped or reordered only when the user says so explicitly. If work in a later stage exposes an unsettled decision, stop and return to grill for that decision.

## Domain language

Use the terms in `GLOSSARY.md` exactly. Read `docs/adr/` before changing anything an ADR covers.
