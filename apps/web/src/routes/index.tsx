import { Button } from "@survey-harness/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { authClient } from "@/lib/auth-client";
import { fetchMe } from "@/lib/me";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

const STEPS = [
  "Connect your AI client to the MCP URL below.",
  "Describe the form you want; your AI builds it while you watch the live preview beside the chat.",
  "Publish and share the link with respondents.",
];

function HomeComponent() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    let cancelled = false;
    fetchMe()
      .then((me) => !cancelled && setSignedIn(me !== null))
      .catch(() => !cancelled && setSignedIn(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-8 px-6 py-16">
      <div className="space-y-4">
        <p className="text-sm font-semibold text-muted-foreground">Survey Harness</p>
        <h1 className="text-4xl font-semibold tracking-tight">
          Build forms by chatting with your own AI
        </h1>
        <p className="text-lg text-muted-foreground">
          Bring the AI client you already use. It builds and edits your form through MCP, you review
          it in a live preview, and you publish a link when it is ready.
        </p>
      </div>

      <ol className="space-y-2 text-sm">
        {STEPS.map((step, i) => (
          <li key={step} className="flex gap-3">
            <span className="text-muted-foreground">{i + 1}.</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>

      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">MCP URL</p>
        <code className="block rounded-md border bg-muted px-3 py-2 font-mono text-sm break-all">
          {origin ? `${origin}/mcp` : "/mcp"}
        </code>
      </div>

      <div className="min-h-9">
        {signedIn === null ? null : signedIn ? (
          <Button render={<Link to="/forms" />}>Go to your forms</Button>
        ) : (
          <Button
            onClick={() => authClient.signIn.social({ provider: "google", callbackURL: "/forms" })}
          >
            Continue with Google
          </Button>
        )}
      </div>
    </main>
  );
}
