import { Button } from "@survey-harness/ui/components/button";
import { Card, CardContent } from "@survey-harness/ui/components/card";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ClipboardListIcon, MessageSquareIcon, PlugIcon, SendIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { CopyField } from "@/components/copy-field";
import { ThemeToggle } from "@/components/theme-toggle";
import { authClient } from "@/lib/auth-client";
import { fetchMe } from "@/lib/me";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

const STEPS = [
  {
    icon: PlugIcon,
    title: "Connect",
    text: "Connect your AI client to the MCP URL below.",
  },
  {
    icon: MessageSquareIcon,
    title: "Describe",
    text: "Describe the form you want; your AI builds it while you watch the live preview beside the chat.",
  },
  {
    icon: SendIcon,
    title: "Publish",
    text: "Publish and share the link with respondents.",
  },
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

  const mcpUrl = origin ? `${origin}/mcp` : "/mcp";

  return (
    <div className="min-h-svh bg-background">
      <div className="absolute top-3 right-4">
        <ThemeToggle />
      </div>
      <main className="mx-auto flex min-h-svh max-w-3xl flex-col justify-center gap-10 px-6 py-16">
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ClipboardListIcon className="size-4" />
            </span>
            Survey Harness
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Build forms by chatting with your own AI
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground">
            Bring the AI client you already use. It builds and edits your form through MCP, you
            review it in a live preview, and you publish a link when it is ready.
          </p>
          <div className="min-h-9 pt-2">
            {signedIn === null ? null : signedIn ? (
              <Button size="lg" render={<Link to="/forms" />}>
                Go to your forms
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={() =>
                  authClient.signIn.social({ provider: "google", callbackURL: "/forms" })
                }
              >
                Continue with Google
              </Button>
            )}
          </div>
        </div>

        <ol className="grid gap-3 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <Card className="h-full">
                <CardContent className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {i + 1}
                    </span>
                    <step.icon className="size-4 text-muted-foreground" />
                    <h2 className="text-sm font-medium">{step.title}</h2>
                  </div>
                  <p className="text-sm text-muted-foreground">{step.text}</p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>

        <div className="space-y-2">
          <p className="text-sm font-medium">MCP URL</p>
          <CopyField value={mcpUrl} />
        </div>
      </main>
    </div>
  );
}
