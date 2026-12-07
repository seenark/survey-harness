import { request } from "node:http";

import type { Plugin } from "vite-plus";

/**
 * Dev-only single origin: forwards server paths to the Elysia server, streaming both ways so SSE
 * works. Caddy does this in production. Vite's `server.proxy` and nitro's `devProxy` are both
 * bypassed by the TanStack Start dev handler, so this middleware is registered first.
 */
export function serverProxy(target: string, prefixes: readonly string[]): Plugin {
  const upstream = new URL(target);
  return {
    name: "survey-harness:server-proxy",
    enforce: "pre",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "/";
        if (
          !prefixes.some(
            (prefix) =>
              url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`),
          )
        ) {
          next();
          return;
        }
        const proxied = request(
          {
            hostname: upstream.hostname,
            port: upstream.port,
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
          res.end(`server proxy error: ${error.message}`);
        });
        // The browser going away (e.g. an SSE tab closing) must end the upstream request too.
        res.on("close", () => proxied.destroy());
        req.pipe(proxied);
      });
    },
  };
}
