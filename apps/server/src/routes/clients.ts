import { Elysia } from "elysia";

import { hasBrokenText } from "../clean-text";
import { publishWorkspace } from "../events";
import type { RouteDeps } from "./publish";

const unauthorized = () => Response.json({ error: "Unauthorized" }, { status: 401 });

/** The id in the path, or null when it is not one that could be stored. */
function decodeClientId(raw: string) {
  try {
    const id = decodeURIComponent(raw);
    return hasBrokenText(id) ? null : id;
  } catch {
    return null;
  }
}

/** AI clients the signed-in admin authorised (a consent or a live refresh token), and revoking them. */
export const clientsRoutes = ({ db, sessionWorkspace }: RouteDeps) =>
  new Elysia()
    .get("/api/oauth-clients", async ({ request }) => {
      const current = await sessionWorkspace(request);
      if (!current) return unauthorized();
      const userId = current.user.id;
      const now = new Date();
      const clients = await db.oauthClient.findMany({
        where: {
          OR: [
            { oauthconsents: { some: { userId } } },
            { oauthrefreshtokens: { some: { userId, revoked: null, expiresAt: { gt: now } } } },
          ],
        },
        select: {
          clientId: true,
          name: true,
          createdAt: true,
          oauthconsents: { where: { userId }, select: { createdAt: true } },
        },
      });
      const rows = await Promise.all(
        clients.map(async (client) => {
          const [firstToken, lastToken, lastRevision] = await Promise.all([
            db.oauthRefreshToken.findFirst({
              where: { userId, clientId: client.clientId },
              orderBy: { createdAt: "asc" },
              select: { createdAt: true },
            }),
            db.oauthRefreshToken.findFirst({
              where: { userId, clientId: client.clientId },
              orderBy: { createdAt: "desc" },
              select: { createdAt: true },
            }),
            db.revision.findFirst({
              where: {
                authorClientId: client.clientId,
                form: { workspaceId: current.workspace.id },
              },
              orderBy: { createdAt: "desc" },
              select: { createdAt: true },
            }),
          ]);
          const authorised = [
            ...client.oauthconsents.map((c) => c.createdAt),
            firstToken?.createdAt,
          ].filter((d): d is Date => d != null);
          const used = [lastToken?.createdAt, lastRevision?.createdAt].filter(
            (d): d is Date => d != null,
          );
          const latest = (dates: Date[]) =>
            dates.length > 0 ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;
          const earliest =
            authorised.length > 0
              ? new Date(Math.min(...authorised.map((d) => d.getTime())))
              : client.createdAt;
          return {
            clientId: client.clientId,
            name: client.name ?? client.clientId,
            createdAt: earliest,
            lastUsedAt: latest(used),
          };
        }),
      );
      rows.sort((a, b) => (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0));
      return { clients: rows };
    })
    // Client ids are URLs (CIMD), so the id spans path segments.
    .delete("/api/oauth-clients/*", async ({ request, params, status }) => {
      const current = await sessionWorkspace(request);
      if (!current) return unauthorized();
      const clientId = decodeClientId(params["*"]);
      if (clientId === null) return status(404, { error: "Client not found" });
      const where = { userId: current.user.id, clientId };
      const [consents, refresh, access] = await db.$transaction([
        db.oauthConsent.deleteMany({ where }),
        db.oauthRefreshToken.deleteMany({ where }),
        db.oauthAccessToken.deleteMany({ where }),
      ]);
      if (consents.count + refresh.count + access.count === 0) {
        return status(404, { error: "Client not found" });
      }
      publishWorkspace(current.workspace.id, { type: "client_revoked", clientId });
      return { ok: true };
    });
