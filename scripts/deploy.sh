#!/usr/bin/env bash
# Sync the repo to the host and (re)build + start the prod stack there.
# Images are built on the host, so no cross-arch builds. Needs ~/survey-harness/.env.prod
# on the host (see deploy/env.prod.example).
set -euo pipefail

HOST="${DEPLOY_HOST:-local-ubuntu-server}"
DIR="${DEPLOY_DIR:-survey-harness}"
cd "$(dirname "$0")/.."

rsync -az --delete \
  --exclude node_modules \
  --exclude .git \
  --include '.env.schema' \
  --exclude '.env*' \
  --exclude ssh.md \
  --exclude .output \
  --exclude dist \
  --exclude .beads/embeddeddolt \
  --exclude packages/db/prisma/generated \
  ./ "$HOST:$DIR/"

ssh "$HOST" "cd $DIR && test -f .env.prod && mkdir -p \"\$(. ./.env.prod; echo \${BACKUP_DIR:-/home/codesook/backups/survey-harness})\" && docker compose -f compose.prod.yaml --env-file .env.prod up -d --build --remove-orphans"
