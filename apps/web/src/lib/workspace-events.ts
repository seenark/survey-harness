import { useEffect, useRef } from "react";

import { connectLive, type LiveEnv } from "@/lib/live-source";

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

// The server names each SSE frame after its type, so every type needs its own listener.
const TYPES: Record<WorkspaceEvent["type"], true> = {
  form_created: true,
  draft_changed: true,
  published: true,
  response_submitted: true,
  client_used: true,
  client_revoked: true,
};

/** The session-scoped workspace stream. `onReconnect` fires when events may have been missed. */
export function connectWorkspaceEvents(
  onEvent: (event: WorkspaceEvent) => void,
  onReconnect: () => void,
  env?: LiveEnv,
) {
  return connectLive(
    "/api/events",
    {
      types: Object.keys(TYPES),
      onEvent: (e) => {
        try {
          onEvent(JSON.parse(e.data) as WorkspaceEvent);
        } catch {
          // ignore malformed frames
        }
      },
      onOpen: (missed) => {
        if (missed) onReconnect();
      },
    },
    env,
  );
}

export function useWorkspaceEvents(
  onEvent: (event: WorkspaceEvent) => void,
  onReconnect?: () => void,
) {
  const handlers = useRef({ onEvent, onReconnect });
  handlers.current = { onEvent, onReconnect };

  useEffect(
    () =>
      connectWorkspaceEvents(
        (event) => handlers.current.onEvent(event),
        () => handlers.current.onReconnect?.(),
      ),
    [],
  );
}
