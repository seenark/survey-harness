import type { Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";

export type SessionUser = { id: string; name: string; email: string; image?: string | null };

/** Thrown by the admin session helper for a signed-in user without a Workspace; the app answers it with 403 `no_workspace`. */
export class NoWorkspaceError extends Error {}

/** Resolves the signed-in user (a Member, with or without a Workspace) from a request's cookies, or null. */
export type SessionUserOf = (request: Request) => Promise<SessionUser | null>;

export function createSessionUser(auth: Auth): SessionUserOf {
  return async (request) => (await auth.api.getSession({ headers: request.headers }))?.user ?? null;
}

export type SessionWorkspace = (request: Request) => Promise<{
  user: SessionUser;
  workspace: { id: string; name: string };
} | null>;

/**
 * Resolves the signed-in admin and their Workspace, or null when signed out. A user without a
 * Workspace is refused with NoWorkspaceError: workspaces are only created for allowlisted emails.
 */
export function createSessionWorkspace(db: Database, sessionUser: SessionUserOf): SessionWorkspace {
  return async (request) => {
    const user = await sessionUser(request);
    if (!user) return null;
    const workspace = await db.workspace.findUnique({ where: { ownerId: user.id } });
    if (!workspace) throw new NoWorkspaceError();
    return { user, workspace };
  };
}
