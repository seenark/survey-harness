# Deploy

`scripts/deploy.sh` rsyncs the repo to `local-ubuntu-server:~/coforms` and runs
`docker compose -f compose.prod.yaml --env-file .env.prod up -d --build` there.
Create `~/coforms/.env.prod` on the host first, from `deploy/env.prod.example`
(`--delete` rsync never touches it: `.env*` is excluded).

- Only `127.0.0.1:8310` (Caddy) is published. Point the Cloudflare tunnel hostname at `http://localhost:8310`.
- Caddy: `/api/*`, `/mcp*`, `/.well-known/*` -> server; `/<S3_BUCKET>/*` -> RustFS (path-style presigned
  URLs, `S3_PUBLIC_ENDPOINT` = `PUBLIC_URL`); everything else -> web.
- Server runs `prisma migrate deploy` on every start.
- Request bodies are capped at 3 MB (Caddy and the server). `POST` to a Form's `logo` and `images` routes
  allows 5184 KiB (a 5 MiB image plus form overhead); the bucket path allows 25 MB. Containers have
  memory limits (server/web 512m, postgres/rustfs 1g, caddy 128m).
- Caddy adds `nosniff`, `Referrer-Policy` and `X-Frame-Options: DENY`. Bucket responses get a sandbox CSP;
  `/<S3_BUCKET>/uploads/*` is always served as an attachment, logos stay inline.
- Caddy forwards `CF-Connecting-IP` untouched; Better Auth reads it first for rate limiting.
- `ALLOWED_EMAILS` (comma-separated) decides who gets a workspace to build Forms; empty means every account gets one. Any Google account can sign up as a Member (answers only, no workspace).
- Admin API mutations under `/api/*` (except `/api/auth/*` and `/api/public/*`) require an `Origin` header equal to `BETTER_AUTH_URL`.
- Generate secrets with `openssl rand -hex 32`.

## Applying a Caddyfile change

`deploy/Caddyfile` is mounted into the running Caddy, and its admin API is off, so `up -d --build` alone
does not load a change. After `scripts/deploy.sh`, restart Caddy on the host:

```sh
cd ~/coforms && docker compose -f compose.prod.yaml --env-file .env.prod restart caddy
```

The image limit change (5 MB images and logos) needs this once. Until then uploads over 3 MB get a 413.

## Backups

The `backup` service writes `coforms-<UTC timestamp>.sql.gz` daily to `BACKUP_DIR`
(default `/home/codesook/backups/coforms`), keeping 14 days. Object storage (RustFS volume) is not backed up.

## Restore

```sh
cd ~/coforms
gunzip -c /home/codesook/backups/coforms/coforms-<stamp>.sql.gz \
  | docker compose -f compose.prod.yaml --env-file .env.prod exec -T postgres psql -U postgres -d coforms
```

## Cut-over from survey-harness (manual)

1. In Cloudflare Tunnel, add public hostname `coforms.codesook.dev` with service `HTTP` and URL `localhost:8310`.
2. In the Google OAuth client, add authorised origin `https://coforms.codesook.dev` and redirect URI `https://coforms.codesook.dev/api/auth/callback/google`.
3. On the server, create `~/coforms/.env.prod` by copying `~/survey-harness/.env.prod`; change the URLs, `S3_BUCKET` and database name to coforms.
4. Deploy coforms.
5. Stop and remove the old survey-harness stack and its volumes. Remove `/home/codesook/backups/survey-harness` and `~/survey-harness`.
6. Re-add the MCP connector in each AI client with `https://coforms.codesook.dev/mcp`.
