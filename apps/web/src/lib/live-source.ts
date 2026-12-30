type Source = {
  readonly readyState: number;
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  close: () => void;
};

/** `lost` also covers the wait between recreations. */
export type LiveStatus = "connecting" | "open" | "lost";

export type LiveEnv = {
  open: (url: string) => Source;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (timer: unknown) => void;
  /** Emits `online` when the network comes back. */
  network: Pick<EventTarget, "addEventListener" | "removeEventListener">;
};

const browserEnv = (): LiveEnv => ({
  open: (url) => new EventSource(url, { withCredentials: true }),
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: (timer) => window.clearTimeout(timer as number),
  network: window,
});

export type LiveHandlers = {
  /** SSE event names to deliver; unnamed frames are `message`. */
  types: readonly string[];
  onEvent: (event: MessageEvent<string>) => void;
  /** `missed` is true when events may have been lost before this open, so state must be refetched. */
  onOpen: (missed: boolean) => void;
  onLost?: () => void;
};

const CLOSED = 2;
const MAX_DELAY_MS = 30_000;

/**
 * An EventSource that does not give up. The browser retries a dropped stream itself, but closes
 * for good after a non-200 answer; a closed one is recreated here. Returns the cleanup.
 */
export function connectLive(url: string, handlers: LiveHandlers, env: LiveEnv = browserEnv()) {
  let source: Source;
  let timer: unknown;
  let failures = 0;
  let missed = false;

  const connect = () => {
    timer = undefined;
    const current = env.open(url);
    source = current;
    current.addEventListener("open", () => {
      failures = 0;
      handlers.onOpen(missed);
      missed = true;
    });
    current.addEventListener("error", () => {
      missed = true;
      handlers.onLost?.();
      if (current.readyState !== CLOSED) return;
      timer = env.setTimeout(connect, Math.min(1000 * 2 ** failures++, MAX_DELAY_MS));
    });
    for (const type of handlers.types) {
      current.addEventListener(type, (event) => handlers.onEvent(event as MessageEvent<string>));
    }
  };

  const online = () => {
    if (timer === undefined) return;
    env.clearTimeout(timer);
    connect();
  };

  env.network.addEventListener("online", online);
  connect();
  return () => {
    env.network.removeEventListener("online", online);
    env.clearTimeout(timer);
    timer = undefined;
    source.close();
  };
}
