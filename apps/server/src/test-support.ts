import type { Auth } from "@survey-harness/auth";
import type { Database } from "@survey-harness/db";

/** Empties every table so each test starts from a clean database. */
export async function resetDb(db: Database) {
  await db.$executeRawUnsafe(
    `TRUNCATE TABLE "workspace", "session", "account", "verification", "user" CASCADE`,
  );
}

async function sign(value: string, secret: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Buffer.from(sig).toString("base64");
}

/**
 * Creates a user through Better Auth's internal adapter (so create hooks run, as
 * on a real first sign-in) plus a live session; returns the Cookie header value.
 */
export async function createSignedInUser(
  auth: Auth,
  { name, email }: { name: string; email: string },
) {
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.createUser(
    { name, email, emailVerified: true },
    { method: "oauth", oauth: { providerId: "google" } },
  );
  const session = await ctx.internalAdapter.createSession(user.id, false);
  const signature = await sign(session.token, ctx.secret);
  const cookie = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
  return { user, cookie };
}
