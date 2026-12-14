/**
 * Fixed-window limiter keyed by an opaque string. O(1) per hit: expired keys are swept at most
 * once per window, and the map is capped (oldest key evicted) so hostile keys cannot grow it.
 */
export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
  maxKeys = 10_000,
) {
  const windows = new Map<string, { start: number; count: number }>();
  let swept = now();
  const retryAfter = (start: number, t: number) =>
    Math.max(1, Math.ceil((start + windowMs - t) / 1000));
  return {
    /** Counts a hit; returns seconds to wait when over the limit, else null. */
    hit(key: string): number | null {
      const t = now();
      if (t - swept >= windowMs) {
        swept = t;
        for (const [k, w] of windows) if (w.start + windowMs <= t) windows.delete(k);
      }
      const w = windows.get(key);
      if (w && w.start + windowMs > t) {
        if (w.count >= limit) return retryAfter(w.start, t);
        w.count++;
        return null;
      }
      windows.delete(key);
      windows.set(key, { start: t, count: 1 });
      if (windows.size > maxKeys) windows.delete(windows.keys().next().value!);
      return null;
    },
    /** Seconds to wait if the key is already over the limit, without counting a hit. */
    peek(key: string): number | null {
      const t = now();
      const w = windows.get(key);
      return w && w.start + windowMs > t && w.count >= limit ? retryAfter(w.start, t) : null;
    },
  };
}

const limited = (retryAfter: number) =>
  Response.json(
    { error: "rate_limited", error_description: "Too many requests" },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );

/** Client address as set by the Cloudflare edge; Caddy forwards both headers untouched. */
const clientIp = (request: Request) =>
  request.headers.get("cf-connecting-ip") ??
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
  "unknown";

/**
 * /mcp limits, both applied by the handler around token verification:
 * - `beforeAuth`/`failedAuth`: per IP, only failed authentications count, so a flood of garbage
 *   tokens is cut off before any JWT work and cannot grow memory (bounded map).
 * - `verified`: 120 requests per minute per verified user:client.
 */
export function createMcpLimits(limit = 120, failureLimit = 60) {
  const perToken = createRateLimiter(limit, 60_000);
  const failures = createRateLimiter(failureLimit, 60_000);
  return {
    beforeAuth(request: Request): Response | undefined {
      const wait = failures.peek(clientIp(request));
      return wait === null ? undefined : limited(wait);
    },
    failedAuth(request: Request) {
      failures.hit(clientIp(request));
    },
    verified(userId: string, clientId: string): Response | undefined {
      const wait = perToken.hit(`${userId}:${clientId}`);
      return wait === null ? undefined : limited(wait);
    },
  };
}
export type McpLimits = ReturnType<typeof createMcpLimits>;
