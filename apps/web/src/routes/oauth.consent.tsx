import { Button } from "@survey-harness/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@survey-harness/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, ClipboardListIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/oauth/consent")({
  ssr: false,
  validateSearch: z.object({
    client_id: z.string().optional(),
    scope: z.string().optional(),
    redirect_uri: z.string().optional(),
  }),
  component: ConsentPage,
});

const SCOPE_LABELS: Record<string, string> = {
  openid: "Confirm who you are",
  profile: "See your name and picture",
  email: "See your email address",
  offline_access: "Stay connected until you revoke access",
};

type PublicClient = { client_name?: string; client_uri?: string };

/** Host of the redirect URI, or the raw value when it is not a URL. */
function hostOf(uri: string) {
  try {
    return new URL(uri).host || uri;
  } catch {
    return uri;
  }
}

function ConsentPage() {
  const { client_id, scope, redirect_uri } = Route.useSearch();
  const [client, setClient] = useState<PublicClient>();
  useEffect(() => {
    if (!client_id) return;
    void authClient
      .$fetch<PublicClient>("/oauth2/public-client", { query: { client_id } })
      .then(({ data }) => setClient(data ?? undefined));
  }, [client_id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The server verifies the signed authorization query; the plugin client attaches it and then
  // sends the browser back to the AI client.
  async function decide(accept: boolean) {
    setBusy(true);
    setError(undefined);
    const { error } = await authClient.oauth2.consent({ accept });
    if (error) {
      setError(error.message ?? "Something went wrong. Start again from your AI client.");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <span className="mb-2 flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ClipboardListIcon className="size-5" />
          </span>
          <CardTitle>Connect an AI client</CardTitle>
          <CardDescription>
            <strong>{client?.client_name ?? "An AI client"}</strong> wants to build and edit forms
            in your workspace. It can never publish a form; only you can.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>
              Unverified app: anyone can register an app under any name. Only allow it if you
              started this connection yourself.
              {redirect_uri ? (
                <>
                  {" "}
                  After you decide, you will be sent to <strong>{hostOf(redirect_uri)}</strong>.
                </>
              ) : null}
            </span>
          </p>
          <ul className="space-y-1.5 text-sm">
            {[
              "Create, read and edit the forms in your workspace",
              ...(scope?.split(" ") ?? []).flatMap((s) =>
                SCOPE_LABELS[s] ? [SCOPE_LABELS[s]] : [],
              ),
            ].map((label) => (
              <li key={label} className="flex items-start gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
                {label}
              </li>
            ))}
          </ul>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <div className="flex gap-2">
            <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>
              Allow
            </Button>
            <Button
              className="flex-1"
              variant="outline"
              disabled={busy}
              onClick={() => decide(false)}
            >
              Deny
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
