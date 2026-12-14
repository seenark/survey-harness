# Spec: rename to coforms

## Problem Statement

The product still carries its working name, survey-harness, everywhere: in the wordmark and page titles the admin and respondents read, in the package names and imports developers read, in the MCP server name AI clients show, and in the Docker, database, bucket and backup names the operator runs. The operator has chosen the real name, **coforms**, with a koala as its mascot. The old name now makes the product look unfinished, and every new feature written under it adds more to rename later. There are no users besides the operator, so this is the cheapest moment to rename completely.

## Solution

Everything that names the product becomes coforms in one cut-over, and the product gets a koala mascot. The public address becomes `coforms.codesook.dev`. The database, uploaded files and backups start fresh; nothing is migrated. The only things that keep the old name are the GitHub repository and its remote, and the operator's local checkout folder.

## User Stories

1. As an admin, I want the app to show the name coforms in its wordmark, page titles and sign-in page, so that I know what product I am using.
2. As an admin, I want the wordmark to be lowercase "coforms" set as type beside a koala, so that the brand is recognisable at a glance.
3. As an admin, I want a koala in the browser tab icon and app icon, so that I can find the coforms tab among many.
4. As an admin, I want empty pages (no Forms, no Responses, no comments) to show the koala with the next step, so that empty states feel friendly rather than broken.
5. As an admin, I want the not-found and error pages to show the koala, so that a dead end still feels like part of the product.
6. As a visitor, I want the landing page hero to show the koala with the product working, so that the brand and the product are introduced together.
7. As a visitor, I want the landing page, its title and its share preview to say coforms, so that what I share carries the right name.
8. As an admin authorising an AI client, I want the consent page to say coforms, so that I know which service I am giving access to.
9. As a respondent, I want the Form to show the business's brand and only a small "ขับเคลื่อนโดย coforms" footer, so that the Form still belongs to the business that sent it.
10. As an admin, I want to reach the product at `coforms.codesook.dev`, so that the address matches the name.
11. As an admin, I want my AI client to show the MCP server as coforms, so that I can tell it apart from other connectors.
12. As an admin, I want to sign in again once after the rename, so that I start from a clean session on the new address.
13. As a developer, I want every workspace package published under the `@coforms` scope and the root package named coforms, so that imports read as the product's own code.
14. As a developer, I want no trace of the old name left in code, config, docs or scripts except the GitHub repository URL, so that nobody wonders which name is current.
15. As a developer, I want the Form theme's CSS variables named with a `--co-` prefix, so that they read as coforms variables and are not confused with Cloudflare's `cf` abbreviation.
16. As a developer, I want the respondent's saved resume key in the browser prefixed `coforms:`, so that it is clearly ours.
17. As the operator, I want the Docker Compose project, containers, network and volumes named coforms, so that `docker ps` and `docker volume ls` show the product's name.
18. As the operator, I want the database, the file bucket and its public path prefix named coforms, so that the storage matches the product.
19. As the operator, I want backups written to a coforms backup folder as `coforms-<timestamp>` dumps, with pruning and the health check matching the new names, so that old dumps are pruned and the backup container reports healthy.
20. As the operator, I want the deploy script to deploy into `~/coforms` by default, so that the new stack lives in a folder named after it.
21. As the operator, I want the deploy README to list the manual steps outside the repository (tunnel hostname, Google OAuth, new server folder, removing the old stack), so that I can finish the cut-over by hand.
22. As the operator, I want the database to start empty from the single baseline migration, so that I do not carry test data from the working-name era.
23. As a reader of the docs, I want older specs that recorded the working name to say it was later renamed to coforms, so that history stays true and current.

## Implementation Decisions

### Names

- Product name in prose and UI: **coforms**, always lowercase, including at the start of a sentence in UI copy. There is no Thai name.
- Package scope `@coforms/*` for every workspace package; root package `coforms`. Every import, tsconfig base reference and path alias, shadcn alias and CSS import moves together, and the lockfile is regenerated.
- MCP server name `coforms`; the protected resource metadata `resource_name` is "coforms MCP".
- The web server-proxy plugin name and the better-t-stack record in the project config use coforms.
- Better Auth gets `cookiePrefix: "coforms"`, so cookies are named `coforms.session_token` and so on. A colon is not allowed in cookie names. Existing sessions end.
- Respondent resume keys in localStorage use the prefix `coforms:partial:`. No fallback read of the old key.
- The Form theme CSS variables are renamed from `--sh-*` to `--co-*` throughout the renderer, the respondent page and the settings page.

### Infrastructure

- Compose project name `coforms` in both the development and production files; development container names `coforms-postgres` and `coforms-rustfs`; explicit development volume names `coforms_postgres_data` and `coforms_rustfs_data`.
- Database name `coforms`; test database `coforms_test`.
- `S3_BUCKET=coforms` in the env schema and the production example; Caddy's bucket path prefix and the Vite development proxy prefix follow the variable.
- Backups: default folder `/home/codesook/backups/coforms`, dump files `coforms-<timestamp>.sql.gz`, and the retention and health-check globs match that name.
- Deploy directory default `~/coforms`.
- Public host `coforms.codesook.dev` in the production env example (`PUBLIC_URL`, `BETTER_AUTH_URL`, `CORS_ORIGIN`, `S3_PUBLIC_ENDPOINT`). `forms.codesook.dev` is dropped with no redirect.
- No data migration. Production starts from empty volumes and the existing single baseline migration.

### Mascot

- A koala drawn by the AI as flat SVG in the teal and neutral tokens, light and dark aware, in four poses: default, waving (sign-in, landing), empty (empty states), and confused (not found, errors).
- Placements: favicon and app icon, wordmark lockup, empty states, sign-in, not-found and error pages, landing hero. Never inside a respondent's Form other than the small powered-by footer, which uses the wordmark only.
- The landing page keeps its design-taste-frontend build; the koala is an asset passed in, not a new section.
- Decorative koalas have empty alt text; the wordmark lockup's accessible name is "coforms".

### Docs

- README, deploy README, glossary intro if needed, and both earlier specs get the new name. Where an earlier spec recorded a decision about the name ("`survey-harness` is a working name", "The name stays 'Survey Harness'"), the sentence is kept and followed by "(later renamed to coforms)".
- The GitHub repository URL and the beads remote stay as they are.

### Manual steps for the operator (listed in the deploy README)

- Add `coforms.codesook.dev` as a public hostname in the Cloudflare Tunnel.
- Add the new authorised origin and redirect URIs in the Google OAuth client.
- On the server, create `~/coforms` with `.env.prod`, deploy, then remove the old stack, its volumes, the old backup folder and `~/survey-harness`.
- Re-add the MCP connector in each AI client with the new URL.

## Testing Decisions

- A good test drives a module through its public interface and asserts what a caller sees. The rename keeps behaviour, so it adds no new tests.
- Verification is the project's static checks (typecheck and lint across all packages) plus the existing engine and server suites, which must pass unchanged apart from expected names (the test database name, the MCP server name and protected resource metadata assertions in the server suite).
- Prior art: the server's `mcp` and `app` test files assert the server name and the resource metadata.
- A repository-wide search for the old name in every spelling (`survey-harness`, `survey_harness`, `Survey Harness`, `--sh-`, `sh:partial`) must return only the GitHub repository URLs and the "(later renamed to coforms)" history notes. This is a ticket acceptance check, not a stored test.
- The mascot and wordmark are checked by eye at 390, 768 and 1440 wide in light and dark modes, like every UI ticket in the redesign spec.

## Out of Scope

- Renaming the GitHub repository or its remote, and the operator's local checkout folder.
- Migrating any data, uploaded files or backups.
- A redirect from `forms.codesook.dev`.
- A Thai product name, a redrawn logo beyond the koala and type wordmark, or merchandise-style mascot work.
- Any behaviour change.

## Further Notes

- This spec comes first of four (rename, Form model and rich content, MCP, Members). The others are written with the new names.
- Terms follow `GLOSSARY.md`.
