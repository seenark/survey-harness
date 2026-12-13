/** Minimal in-process bus: one listener set per Form. Single server process only. */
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

const listeners = new Map<string, Set<Listener>>();

/** Subscribes to a Form's events; returns the unsubscribe function. */
export function subscribe(formId: string, fn: Listener): () => void {
  let set = listeners.get(formId);
  if (!set) listeners.set(formId, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(formId);
  };
}

export function publish(formId: string, event: FormEvent): void {
  for (const fn of listeners.get(formId) ?? []) {
    try {
      fn(event);
    } catch (error) {
      // One broken subscriber must not stop the rest or fail the write that triggered it.
      console.error("form event listener failed", error);
    }
  }
}
