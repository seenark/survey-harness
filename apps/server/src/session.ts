import type { Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";
import { getOrCreateWorkspace } from "@coforms/db/workspace";

export type SessionWorkspace = (request: Request) => Promise<{
  user: { id: string; name: string; email: string; image?: string | null };
  workspace: { id: string; name: string };
} | null>;

/** Resolves the signed-in admin and their Workspace from a request's cookies, or null. */
export function createSessionWorkspace(db: Database, auth: Auth): SessionWorkspace {
  return async (request) => {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return null;
    return { user: session.user, workspace: await getOrCreateWorkspace(db, session.user.id) };
  };
}
