import { Button } from "@survey-harness/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/login")({
  validateSearch: z.object({ redirect: z.string().optional() }),
  component: LoginPage,
});

function LoginPage() {
  const { redirect } = Route.useSearch();
  // Only same-origin paths; an MCP client's authorize request is carried by the oauth plugin client.
  const callbackURL = redirect?.startsWith("/") && !redirect.startsWith("//") ? redirect : "/forms";

  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6 text-center">
        <div className="space-y-2">
          <p className="text-sm font-semibold">Survey Harness</p>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="text-sm text-muted-foreground">
            Use your Google account to build forms with your AI client.
          </p>
        </div>
        <Button
          className="w-full"
          onClick={() => authClient.signIn.social({ provider: "google", callbackURL })}
        >
          Continue with Google
        </Button>
      </div>
    </main>
  );
}
