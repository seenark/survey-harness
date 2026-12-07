import { Button } from "@survey-harness/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";

import { authClient } from "@/lib/auth-client";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  return (
    <div className="mx-auto mt-10 w-full max-w-md p-6">
      <h1 className="mb-6 text-center text-3xl font-bold">Welcome</h1>
      <Button
        className="w-full"
        onClick={() => authClient.signIn.social({ provider: "google", callbackURL: "/forms" })}
      >
        Continue with Google
      </Button>
    </div>
  );
}
