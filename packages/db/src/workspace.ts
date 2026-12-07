import type { Database } from "./index";

/**
 * Returns the user's Workspace, creating it if missing. Idempotent: ownerId is
 * unique, so concurrent callers converge on one row.
 */
export async function getOrCreateWorkspace(db: Database, userId: string) {
  const existing = await db.workspace.findUnique({ where: { ownerId: userId } });
  if (existing) return existing;
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  return db.workspace.upsert({
    where: { ownerId: userId },
    update: {},
    create: { ownerId: userId, name: `${user.name}'s workspace` },
  });
}
