import { Button } from "@coforms/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { Koala } from "@/components/koala";
import { Wordmark } from "@/components/wordmark";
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
    <main className="flex min-h-svh items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center">
        <Koala pose="waving" size={128} />
        <Wordmark mark={false} className="text-2xl" />
        <p className="text-muted-foreground">สร้างและแก้ไขฟอร์มร่วมกับ AI ของคุณ</p>
        <Button
          size="lg"
          className="w-full"
          onClick={() => authClient.signIn.social({ provider: "google", callbackURL })}
        >
          เข้าสู่ระบบด้วย Google
        </Button>
      </div>
    </main>
  );
}
