# coforms

coforms is an MCP-native form builder. You describe a Form to your own AI client; coforms stores, checks, simulates and serves it. The project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack).

## Connect your AI client

The MCP endpoint is `https://coforms.codesook.dev/mcp` (remote, Streamable HTTP, OAuth). Clients register with a Client ID Metadata Document (ADR 0006), so only clients that support CIMD can connect.

- **Claude** (claude.ai, Desktop, Claude Code): Settings → Connectors → Add custom connector, paste the URL, sign in with Google and allow. Claude Code: `claude mcp add --transport http coforms https://coforms.codesook.dev/mcp`.
- **ChatGPT**: Settings → Apps & Connectors → Create (developer mode), paste the URL, choose OAuth, sign in and allow.
- **VS Code / GitHub Copilot** (1.106+): Command Palette → "MCP: Add Server" → HTTP, paste the URL, then sign in when prompted.
- **Not supported**: Cursor, Windsurf and Gemini CLI, which do not support CIMD client registration yet.

Access is `forms:read` (read Forms, Issues, Test cases) or `forms:write` (also create, edit and delete). No client can publish: the admin confirms every publish on the Form's page. The tool table and its measured token cost (12 tools, 1,578 o200k tokens) are in `apps/server/src/mcp/TOOL-TABLE.md`; rerun `bun apps/server/src/mcp/measure-tools.ts` after changing a tool.

## Features

- **TypeScript** - For type safety and improved developer experience
- **TanStack Start** - SSR framework with TanStack Router
- **TailwindCSS** - Utility-first CSS for rapid UI development
- **Shared UI package** - shadcn/ui primitives live in `packages/ui`
- **Elysia** - Type-safe, high-performance framework
- **Bun** - Runtime environment
- **Prisma** - TypeScript-first ORM
- **PostgreSQL** - Database engine
- **Authentication** - Better-Auth
- **Vite+** - Unified Vite toolchain, workspace task runner, linting, and formatting

## Getting Started

First, install the dependencies:

```bash
bun install
```

## Database Setup

Generate the Prisma client before development, typechecking, or building, including in CI and deployment builds. Run this again after changing the Prisma schema:

```bash
bun run db:generate
```

This project uses PostgreSQL with Prisma.

1. Make sure you have a PostgreSQL database set up.
2. Update your `apps/server/.env` file with your PostgreSQL connection details.

3. Apply the schema to your database:

```bash
bun run db:push
```

Then, run the development server:

```bash
bun run dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application.
The API is running at [http://localhost:3000](http://localhost:3000).

## UI Customization

React web apps in this stack share shadcn/ui primitives through `packages/ui`.

- Change design tokens and global styles in `packages/ui/src/styles/globals.css`
- Update shared primitives in `packages/ui/src/components/*`
- Adjust shadcn aliases or style config in `packages/ui/components.json` and `apps/web/components.json`

### Add more shared components

Run this from the project root to add more primitives to the shared UI package:

```bash
npx shadcn@latest add accordion dialog popover sheet table -c packages/ui
```

Import shared components like this:

```tsx
import { Button } from "@coforms/ui/components/button";
```

### Add app-specific blocks

If you want to add app-specific blocks instead of shared primitives, run the shadcn CLI from `apps/web`.

## Environment Configuration

Each app owns its environment schema in `.env.schema`. Varlock generates `src/env.ts` during installation; run `bun run env:generate` after changing a schema. Commit schemas, and keep secrets in ignored env files or your deployment platform.

Import the generated `ENV` accessor in application code. Shared database and auth packages receive configuration or initialized clients from the application. See [Varlock's monorepo guide](https://varlock.dev/guides/monorepos/).

Bun's automatic env loading is disabled in `bunfig.toml`; the framework integration or server bootstrap loads Varlock. Node deployments must include Varlock and its dependencies alongside the app schema.

Run standalone Node/Bun tools that use Varlock from the owning app directory so they load that app's schema and env files. `env:generate` only generates TypeScript files; it does not initialize environment values in a subsequent command.

## Deployment

### Docker Compose

- Target: web + server
- Config: `docker-compose.yml` (app Dockerfiles live in `apps/*/Dockerfile`)
- Build images: bun run docker:build
- Start: bun run docker:up
- Logs: bun run docker:logs
- Stop: bun run docker:down

Environment variables are read from each app's `.env` file (baked into web builds for public variables) and overridden in `docker-compose.yml` for container networking.

For more details, see the guide on [Deploying with Docker Compose](https://www.better-t-stack.dev/docs/guides/docker).

## Git Hooks and Formatting

- Optional native Vite+ hooks: `bun run hooks:setup`
- Docs: [Vite+ commit hooks](https://viteplus.dev/guide/commit-hooks)
- Run checks: `bun run check`

## Project Structure

```
coforms/
├── apps/
│   ├── web/         # Frontend application (React + TanStack Start)
│   └── server/      # Backend API (Elysia)
├── packages/
│   ├── engine/      # Form model, conditions and validation (pure TypeScript)
│   ├── ui/          # Shared shadcn/ui components and styles
│   ├── auth/        # Authentication configuration & logic
│   └── db/          # Database schema & queries
```

## Available Scripts

- `bun run dev`: Start all applications in development mode
- `bun run build`: Build all applications
- `bun run dev:web`: Start only the web application
- `bun run dev:server`: Start only the server
- `bun run check-types`: Check TypeScript types across all apps
- `bun run fuzz`: Fuzz with a random seed for 10 minutes (`--minutes N`, `--seed N`); see [Fuzzing](#fuzzing)
- `bun run db:push`: Push schema changes to database
- `bun run db:generate`: Generate database client/types
- `bun run db:migrate`: Run database migrations
- `bun run db:studio`: Open database studio UI
- `bun run check`: Run Vite+ format/lint checks and workspace TypeScript checks
- `bun run lint`: Run Vite+ lint checks
- `bun run format`: Run Vite+ formatting
- `bun run staged`: Run Vite+ checks against staged files
- `bun run hooks:setup`: Install Vite+ native Git hooks with `vp config`
- `bun run docker:build`: Build the Docker Compose images
- `bun run docker:up`: Build and start the Docker Compose stack
- `bun run docker:logs`: Tail logs from the Docker Compose stack
- `bun run docker:down`: Stop the Docker Compose stack

## Fuzzing

Generated Forms, edits and answers check the engine's rules. Generated requests check that the server's HTTP and MCP routes answer no 500 and no internal text; they use only the local test database (a name ending in `_test`) and local storage, and refuse to start against any other. `bun run test` includes a short run with a fixed seed. Before a deploy, run a longer one:

```bash
bun run fuzz                          # random seed, 10 minutes
bun run fuzz --minutes 30 --seed 42
```

A failure prints its seed, its path, the smallest failing case and the command that replays it. Keep that case as an ordinary test when you fix it.

## Better Auth Schema Generation

After changing auth plugins or schema options, run `bun run auth:generate` from the project root. The script runs the Better Auth CLI through `varlock run` from the owning app directory, loading the auth instance from `src/services.ts`. Review the schema changes, then use your ORM's migration workflow to apply them.
