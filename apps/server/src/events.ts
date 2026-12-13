/** Minimal in-process bus: one listener set per Form and one per Workspace. Single server process only. */
/**
 * Every change the live preview page reacts to. The page refetches the relevant data on each
 * event; payloads stay small.
 */
export type FormEvent =
  | { type: "draft_changed"; revision: number }
  | { type: "tests_changed" }
  | { type: "comments_changed" }
  | { type: "publish_changed"; status: "pending" | "confirmed" | "cancelled"; version?: number }
  | { type: "activity"; kind: string; params: Record<string, unknown> };

type Listener = (event: FormEvent) => void;

/** Changes the Forms list and the connected-clients list react to, across a whole Workspace. */
export type WorkspaceEvent =
  | {
      type: "form_created" | "draft_changed" | "published" | "response_submitted";
      formId: string;
    }
  | { type: "client_used" | "client_revoked"; clientId: string };

class Bus<K extends string, E> {
  private listeners = new Map<K, Set<(event: E) => void>>();

  subscribe(key: K, fn: (event: E) => void): () => void {
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  publish(key: K, event: E): void {
    for (const fn of this.listeners.get(key) ?? []) {
      try {
        fn(event);
      } catch (error) {
        // One broken subscriber must not stop the rest or fail the write that triggered it.
        console.error("event listener failed", error);
      }
    }
  }
}

const forms = new Bus<string, FormEvent>();
const workspaces = new Bus<string, WorkspaceEvent>();

/** Subscribes to a Form's events; returns the unsubscribe function. */
export const subscribe = (formId: string, fn: Listener) => forms.subscribe(formId, fn);
export const publish = (formId: string, event: FormEvent) => forms.publish(formId, event);

export const subscribeWorkspace = (workspaceId: string, fn: (event: WorkspaceEvent) => void) =>
  workspaces.subscribe(workspaceId, fn);
export const publishWorkspace = (workspaceId: string, event: WorkspaceEvent) =>
  workspaces.publish(workspaceId, event);

const CLIENT_USED_THROTTLE_MS = 30_000;
const lastClientUsed = new Map<string, number>();

/** `client_used` for an accepted MCP request, at most once per client per 30 s. */
export function publishClientUsed(workspaceId: string, clientId: string, now = Date.now()): void {
  const key = `${workspaceId}\u0000${clientId}`;
  const last = lastClientUsed.get(key);
  if (last !== undefined && now - last < CLIENT_USED_THROTTLE_MS) return;
  lastClientUsed.set(key, now);
  publishWorkspace(workspaceId, { type: "client_used", clientId });
}
