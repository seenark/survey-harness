/** In-memory sliding-window limiter keyed by an opaque string. */
export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return {
    /** Records a hit; returns seconds to wait when over the limit, else null. */
    hit(key: string): number | null {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((at) => at > t - windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return Math.max(1, Math.ceil((recent[0]! + windowMs - t) / 1000));
      }
      recent.push(t);
      hits.set(key, recent);
      // shortcut: full sweep per hit once the map grows, fine at one key per live token.
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v.at(-1)! <= t - windowMs) hits.delete(k);
      }
      return null;
    },
  };
}

/** 120 requests per minute per bearer token; the token is hashed so it never sits in memory. */
export function createMcpRateLimit(limit = 120) {
  const limiter = createRateLimiter(limit, 60_000);
  return (request: Request): Response | undefined => {
    const token = /^Bearer\s+(\S+)/i.exec(request.headers.get("authorization") ?? "")?.[1];
    // No token: the MCP handler answers 401 without doing any work worth limiting.
    if (!token) return;
    const retryAfter = limiter.hit(new Bun.CryptoHasher("sha256").update(token).digest("hex"));
    if (retryAfter === null) return;
    return Response.json(
      { error: "rate_limited", error_description: "Too many requests" },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  };
}
