import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/react";

// Same-origin: the proxy (Caddy in prod, Vite dev server locally) routes /api/auth to the server.
// oauthProviderClient carries an MCP client's authorization request through sign-in and consent.
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
