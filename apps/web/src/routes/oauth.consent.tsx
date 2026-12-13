import { Button } from "@survey-harness/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { CheckIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { Wordmark } from "@/components/wordmark";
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
  openid: "ยืนยันว่าคุณเป็นใคร",
  profile: "ดูชื่อและรูปของคุณ",
  email: "ดูอีเมลของคุณ",
  offline_access: "เชื่อมต่อต่อเนื่องจนกว่าคุณจะเพิกถอน",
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
      setError(error.message ?? "เกิดข้อผิดพลาด เริ่มใหม่จากแอป AI ของคุณ");
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-6">
      <div className="w-full max-w-md space-y-6">
        <Wordmark className="text-lg" />
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">ขอเชื่อมต่อกับพื้นที่ทำงานของคุณ</p>
          <h1 className="text-2xl font-semibold text-balance">{client?.client_name ?? "แอป AI"}</h1>
          {redirect_uri ? (
            <p className="text-sm text-muted-foreground">
              หลังตัดสินใจ ระบบจะพาคุณกลับไปที่ <strong>{hostOf(redirect_uri)}</strong>
            </p>
          ) : null}
        </div>
        <p className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            แอปที่ยังไม่ได้รับการยืนยัน: ใครก็ลงทะเบียนแอปโดยใช้ชื่อใดก็ได้ อนุญาตเฉพาะเมื่อคุณเป็นคนเริ่มการเชื่อมต่อนี้เอง
          </span>
        </p>
        <section className="space-y-2">
          <h2 className="text-sm font-medium">แอปนี้ทำได้</h2>
          <ul className="space-y-1.5 text-sm">
            {[
              "สร้าง อ่าน และแก้ไขฟอร์มในพื้นที่ทำงานของคุณ",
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
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-medium">แอปนี้ไม่มีวันทำได้</h2>
          <ul className="space-y-1.5 text-sm">
            <li className="flex items-start gap-2">
              <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
              เผยแพร่ฟอร์มเอง (มีแค่คุณที่เผยแพร่ได้)
            </li>
          </ul>
        </section>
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
