// Bun test preload: point the server at the dedicated test database, create it
// if missing, and apply migrations. Runs before any module reads DATABASE_URL.
import path from "node:path";

const TEST_DB = "survey_harness_test";
const BASE = "postgresql://postgres:password@localhost:5442";

process.env.DATABASE_URL = `${BASE}/${TEST_DB}`;
// Tests talk to RustFS directly (no dev proxy), so presigned URLs must target it too.
process.env.S3_PUBLIC_ENDPOINT = process.env.S3_ENDPOINT ?? "http://localhost:9100";

const admin = new Bun.SQL(`${BASE}/postgres`);
const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${TEST_DB}`;
if (existing.length === 0) {
  await admin.unsafe(`CREATE DATABASE ${TEST_DB}`);
}
await admin.close();

const dbPackage = path.resolve(import.meta.dir, "../../../packages/db");
const migrate = Bun.spawnSync(["bunx", "prisma", "migrate", "deploy"], {
  cwd: dbPackage,
  env: process.env,
  stdout: "pipe",
  stderr: "pipe",
});
if (migrate.exitCode !== 0) {
  throw new Error(`prisma migrate deploy failed:\n${migrate.stdout}\n${migrate.stderr}`);
}
