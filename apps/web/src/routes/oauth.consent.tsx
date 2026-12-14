import { Button } from "@coforms/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { Wordmark } from "@/components/wordmark";
import { authClient } from "@/lib/auth-client";
import { NO_WORKSPACE_CODE, NO_WORKSPACE_MCP_MESSAGE } from "@/lib/messages";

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
  "forms:read": "ดูฟอร์ม ผลตรวจ และกรณีทดสอบใน workspace ของคุณ",
  "forms:write": "สร้าง แก้ไข และลบฟอร์ม กรณีทดสอบ และรูปภาพ",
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
      setError(
        (error as { code?: string }).code === NO_WORKSPACE_CODE
          ? NO_WORKSPACE_MCP_MESSAGE
          : (error.message ?? "เกิดข้อผิดพลาด เริ่มใหม่จากแอป AI ของคุณ"),
      );
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-6">
        <Wordmark className="text-lg" />
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-balance">
            {client?.client_name ?? "แอป AI"} ขอเข้าถึง coforms ของคุณ
          </h1>
          {redirect_uri ? (
            <p className="text-sm text-muted-foreground">
              หลังอนุญาต จะกลับไปที่ <strong>{hostOf(redirect_uri)}</strong>
            </p>
          ) : null}
        </div>
        <ul className="space-y-1.5 text-sm">
          {(scope?.split(" ") ?? [])
            // forms:write includes everything forms:read allows, so show the read line too.
            .flatMap((s) => (s === "forms:write" ? ["forms:read", s] : [s]))
            .filter((s, i, all) => all.indexOf(s) === i)
            .flatMap((s) => (SCOPE_LABELS[s] ? [SCOPE_LABELS[s]] : []))
            .map((label) => (
              <li key={label} className="flex items-start gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" />
                {label}
              </li>
            ))}
          <li className="flex items-start gap-2">
            <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            เผยแพร่ฟอร์มไม่ได้ การเผยแพร่ต้องกดยืนยันเองในหน้าเว็บเท่านั้น
          </li>
        </ul>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex gap-2">
          <Button
            size="lg"
            variant="outline"
            className="flex-1"
            disabled={busy}
            onClick={() => decide(true)}
          >
            อนุญาต
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="flex-1"
            disabled={busy}
            onClick={() => decide(false)}
          >
            ปฏิเสธ
          </Button>
        </div>
      </div>
    </main>
  );
}
