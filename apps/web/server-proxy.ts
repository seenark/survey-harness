import { request } from "node:http";

import type { Plugin } from "vite-plus";

export type ProxyRoute = { target: string; prefixes: readonly string[] };

const matches = (url: string, prefix: string) =>
  url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`);

/**
 * Dev-only single origin: forwards server and storage paths upstream, streaming both ways so SSE
 * and uploads work, with the Host header untouched (presigned URLs are signed for this origin).
 * Caddy does this in production. Vite's `server.proxy` and nitro's `devProxy` are both bypassed
 * by the TanStack Start dev handler, so this middleware is registered first.
 */
export function serverProxy(routes: readonly ProxyRoute[]): Plugin {
  const upstreams = routes.map((route) => ({ ...route, url: new URL(route.target) }));
  return {
    name: "survey-harness:server-proxy",
    enforce: "pre",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "/";
        const upstream = upstreams.find((route) => route.prefixes.some((p) => matches(url, p)));
        if (!upstream) {
          next();
          return;
        }
        const proxied = request(
          {
            hostname: upstream.url.hostname,
            port: upstream.url.port,
            path: url,
            method: req.method,
            headers: req.headers,
          },
          (upstreamRes) => {
            res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
            upstreamRes.pipe(res);
          },
        );
        proxied.on("error", (error) => {
          res.statusCode = 502;
          res.end(`dev proxy error: ${error.message}`);
        });
        // The browser going away (e.g. an SSE tab closing) must end the upstream request too.
        res.on("close", () => proxied.destroy());
        req.pipe(proxied);
      });
    },
  };
}
