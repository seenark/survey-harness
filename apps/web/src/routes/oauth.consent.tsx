import { Button } from "@survey-harness/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@survey-harness/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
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

function ConsentPage() {
  const { client_id, scope } = Route.useSearch();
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
    <div className="mx-auto mt-10 w-full max-w-md p-6">
      <Card>
        <CardHeader>
          <CardTitle>Connect an AI client</CardTitle>
          <CardDescription>
            An AI client{client_id ? ` (${client_id})` : ""} wants to build and edit forms in your
            workspace. It can never publish a form; only you can.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Create, read and edit the forms in your workspace</li>
            {(scope?.split(" ") ?? []).map((s) =>
              SCOPE_LABELS[s] ? <li key={s}>{SCOPE_LABELS[s]}</li> : null,
            )}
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
    </div>
  );
}
