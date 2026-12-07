import { createAuthClient } from "better-auth/react";

// Same-origin: the proxy (Caddy in prod, Vite dev server locally) routes /api/auth to the server.
export const authClient = createAuthClient();
