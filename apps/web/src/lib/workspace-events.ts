import { useEffect, useRef } from "react";

export type WorkspaceEvent = {
  type:
    | "form_created"
    | "draft_changed"
    | "published"
    | "response_submitted"
    | "client_used"
    | "client_revoked";
  formId?: string;
  clientId?: string;
};

/**
 * Subscribes to the session-scoped workspace stream. EventSource reconnects by itself;
 * `onReconnect` fires after every open following the first so callers can refetch what they missed.
 */
export function useWorkspaceEvents(
  onEvent: (event: WorkspaceEvent) => void,
  onReconnect?: () => void,
) {
  const handlers = useRef({ onEvent, onReconnect });
  handlers.current = { onEvent, onReconnect };

  useEffect(() => {
    const source = new EventSource("/api/events", { withCredentials: true });
    let opened = false;
    source.onopen = () => {
      if (opened) handlers.current.onReconnect?.();
      opened = true;
    };
    source.onmessage = (e) => {
      try {
        handlers.current.onEvent(JSON.parse(e.data) as WorkspaceEvent);
      } catch {
        // ignore malformed frames
      }
    };
    return () => source.close();
  }, []);
}
