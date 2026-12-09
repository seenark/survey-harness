import { Button } from "@survey-harness/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@survey-harness/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { Skeleton } from "@survey-harness/ui/components/skeleton";
import { createFileRoute } from "@tanstack/react-router";
import { BotIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { CopyField } from "@/components/copy-field";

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

  const dateTime = (d: string) =>
    new Date(d).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="container mx-auto max-w-3xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Connected AI clients</h1>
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
        error ? null : (
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )
      ) : clients.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BotIcon />
            </EmptyMedia>
            <EmptyTitle>No AI clients connected yet</EmptyTitle>
            <EmptyDescription>
              Add the MCP URL below to your AI client to get started.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="space-y-3">
          {clients.map((client) => (
            <li key={client.clientId}>
              <Card>
                <CardContent className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{client.name}</p>
                    <p className="text-sm text-muted-foreground">
                      Connected {dateTime(client.createdAt)} · Last used{" "}
                      {client.lastUsedAt ? dateTime(client.lastUsedAt) : "never"}
                    </p>
                  </div>
                  {confirming === client.clientId ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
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
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setConfirming(client.clientId)}
                    >
                      <Trash2Icon />
                      Revoke
                    </Button>
                  )}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Connect an AI client</CardTitle>
          <CardDescription>
            In your AI client (Claude, ChatGPT, Cursor, …) add a custom MCP server with this URL,
            then sign in with Google and allow access when asked. Then ask it to build a form.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CopyField value={mcpUrl} />
        </CardContent>
      </Card>
    </div>
  );
}
