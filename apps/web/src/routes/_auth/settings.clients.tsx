import { Button } from "@survey-harness/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";

type ConnectedClient = {
  clientId: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export const Route = createFileRoute("/_auth/settings/clients")({
  component: ClientsPage,
});

function ClientsPage() {
  const [clients, setClients] = useState<ConnectedClient[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const mcpUrl = `${typeof window === "undefined" ? "" : window.location.origin}/mcp`;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/oauth-clients", { credentials: "same-origin" });
      if (!res.ok) throw new Error(`Could not load connected clients (${res.status})`);
      setClients(((await res.json()) as { clients: ConnectedClient[] }).clients);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load connected clients");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(clientId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/oauth-clients/${encodeURIComponent(clientId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok && res.status !== 404) throw new Error(`Revoke failed (${res.status})`);
      setConfirming(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Revoke failed");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(mcpUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="container mx-auto max-w-3xl space-y-8 px-4 py-6">
      <div>
        <h1 className="text-2xl font-bold">Connected AI clients</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          AI clients you allowed to build forms for you. Revoking cuts access immediately.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {clients === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : clients.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">
          No AI clients connected yet.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {clients.map((client) => (
            <li key={client.clientId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{client.name}</p>
                <p className="text-sm text-muted-foreground">
                  Connected {new Date(client.createdAt).toLocaleDateString()} · Last used{" "}
                  {client.lastUsedAt ? new Date(client.lastUsedAt).toLocaleString() : "never"}
                </p>
              </div>
              {confirming === client.clientId ? (
                <div className="flex items-center gap-2 text-sm">
                  <span>Revoke {client.name}?</span>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => void revoke(client.clientId)}
                  >
                    {busy ? "Revoking…" : "Confirm revoke"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setConfirming(client.clientId)}>
                  Revoke
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-semibold">Connect an AI client</h2>
        <p className="text-sm text-muted-foreground">
          In your AI client (Claude, ChatGPT, Cursor, …) add a custom MCP server with this URL, then
          sign in with Google and allow access when asked. Then ask it to build a form.
        </p>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1.5 text-sm">
            {mcpUrl}
          </code>
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </section>
    </div>
  );
}
