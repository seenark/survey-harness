# Deploy

`scripts/deploy.sh` rsyncs the repo to `local-ubuntu-server:~/survey-harness` and runs
`docker compose -f compose.prod.yaml --env-file .env.prod up -d --build` there.
Create `~/survey-harness/.env.prod` on the host first, from `deploy/env.prod.example`
(`--delete` rsync never touches it: `.env*` is excluded).

- Only `127.0.0.1:8310` (Caddy) is published. Point the Cloudflare tunnel hostname at `http://localhost:8310`.
- Caddy: `/api/*`, `/mcp*`, `/.well-known/*` -> server; `/<S3_BUCKET>/*` -> RustFS (path-style presigned
  URLs, `S3_PUBLIC_ENDPOINT` = `PUBLIC_URL`); everything else -> web.
- Server runs `prisma migrate deploy` on every start.

## Backups

The `backup` service writes `survey-harness-<UTC timestamp>.sql.gz` daily to `BACKUP_DIR`
(default `/home/codesook/backups/survey-harness`), keeping 14 days. Object storage (RustFS volume) is not backed up.

## Restore

```sh
cd ~/survey-harness
gunzip -c /home/codesook/backups/survey-harness/survey-harness-<stamp>.sql.gz \
  | docker compose -f compose.prod.yaml --env-file .env.prod exec -T postgres psql -U postgres -d survey-harness
```
