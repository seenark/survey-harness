import { Button } from "@survey-harness/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@survey-harness/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { ClipboardListIcon } from "lucide-react";
import { z } from "zod";

import { ThemeToggle } from "@/components/theme-toggle";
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
    <main className="relative flex min-h-svh items-center justify-center bg-background p-6">
      <div className="absolute top-3 right-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-sm text-center">
        <CardHeader className="items-center">
          <span className="mb-2 flex size-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ClipboardListIcon className="size-5" />
          </span>
          <CardTitle className="text-xl">Sign in to Survey Harness</CardTitle>
          <CardDescription>
            Use your Google account to build forms with your AI client.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            className="w-full"
            onClick={() => authClient.signIn.social({ provider: "google", callbackURL })}
          >
            Continue with Google
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
