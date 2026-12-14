import type { Auth } from "@coforms/auth";
import type { Database } from "@coforms/db";
import type { Actor } from "../domain/forms";
import type { Storage } from "../storage";

export type McpDeps = {
  db: Database;
  auth: Auth;
  /** Public origin, e.g. `https://forms.example.com`; used for design page links and OAuth metadata. */
  baseUrl: string;
  /** Object storage (image library). */
  storage: Storage;
};

/** What a verified bearer token resolves to. */
export type Principal = {
  userId: string;
  workspaceId: string;
  clientId: string;
  clientLabel: string;
};

export const actorOf = (p: Principal): Actor => ({
  kind: "ai",
  clientId: p.clientId,
  label: p.clientLabel,
});
