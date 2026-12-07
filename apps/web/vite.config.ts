import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite-plus";

import { serverProxy } from "./server-proxy";

export default defineConfig({
  server: {
    port: 3001,
  },
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [
    serverProxy([
      { target: "http://localhost:3000", prefixes: ["/api", "/mcp", "/.well-known"] },
      // Presigned storage URLs are signed for this origin; RustFS from docker-compose.yml.
      { target: "http://localhost:9100", prefixes: ["/survey-harness"] },
    ]),
    varlockVitePlugin({ ssrInjectMode: "auto-load" }),
    tailwindcss(),
    tanstackStart(),
    nitro({ preset: "bun" }),
    viteReact(),
  ],
});
