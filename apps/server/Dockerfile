FROM oven/bun:1 AS builder
WORKDIR /app

COPY . .
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

# Prisma client is gitignored, so generate it here. generate does not connect;
# the placeholder only satisfies the env() lookup in prisma.config.ts.
RUN cd packages/db && DATABASE_URL=postgresql://build:build@localhost:5432/build bunx --bun prisma generate

ENV NODE_ENV=production
RUN cd apps/server && bun run build

FROM oven/bun:1 AS runner
WORKDIR /app
ENV NODE_ENV=production
# Whole workspace: includes the prisma CLI, schema and migrations for `migrate deploy`.
COPY --from=builder /app /app

EXPOSE 3000

WORKDIR /app/apps/server
# Run as the image's unprivileged user
USER bun
# Apply pending migrations, then start. Runtime env (DATABASE_URL etc.) comes from compose.
CMD ["sh", "-c", "(cd /app/packages/db && bunx --bun prisma migrate deploy) && exec bun dist/index.mjs"]
