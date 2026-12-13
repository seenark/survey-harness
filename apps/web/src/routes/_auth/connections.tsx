import { Button } from "@survey-harness/ui/components/button";
import { Card, CardContent } from "@survey-harness/ui/components/card";
import { createFileRoute } from "@tanstack/react-router";
import { BotIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ConnectSteps } from "@/components/connect-steps";
import { InlineError, SkeletonRows } from "@/components/states";
import { formatWhen, fullDate } from "@/lib/format";
import { useWorkspaceEvents } from "@/lib/workspace-events";

type ConnectedClient = {
  clientId: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export const Route = createFileRoute("/_auth/connections")({
  component: ClientsPage,
});

function ClientsPage() {
  const [clients, setClients] = useState<ConnectedClient[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/oauth-clients", { credentials: "same-origin" });
      if (!res.ok) throw new Error(String(res.status));
      setClients(((await res.json()) as { clients: ConnectedClient[] }).clients);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useWorkspaceEvents(
    (e) => {
      if (e.type === "client_used" || e.type === "client_revoked") void load();
    },
    () => void load(),
  );

  async function revoke(clientId: string) {
    setBusy(true);
    setRevokeError(null);
    try {
      const res = await fetch(`/api/oauth-clients/${encodeURIComponent(clientId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      setConfirming(null);
      await load();
    } catch {
      setRevokeError("เพิกถอนสิทธิ์ไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container mx-auto max-w-3xl space-y-8 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">เชื่อมต่อผู้ช่วย AI</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          ผู้ช่วย AI ที่คุณอนุญาตให้สร้างฟอร์มแทนคุณ การเพิกถอนสิทธิ์มีผลทันที
        </p>
      </div>

      <ConnectSteps />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">ผู้ช่วยที่เชื่อมต่ออยู่</h2>

        {revokeError ? (
          <p role="alert" className="text-sm text-destructive">
            {revokeError}
          </p>
        ) : null}

        {loadError ? (
          <InlineError message="โหลดรายการผู้ช่วย AI ไม่สำเร็จ" onRetry={() => void load()} />
        ) : clients === null ? (
          <SkeletonRows rows={2} />
        ) : clients.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            <BotIcon className="size-4 shrink-0" />
            ยังไม่มีผู้ช่วย AI ที่เชื่อมต่อ ทำตามขั้นตอนด้านบนเพื่อเริ่มต้น
          </p>
        ) : (
          <ul className="space-y-3">
            {clients.map((client) => (
              <li key={client.clientId}>
                <Card>
                  <CardContent className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{client.name}</p>
                      <p className="text-sm text-muted-foreground">
                        เชื่อมต่อเมื่อ{" "}
                        <time dateTime={client.createdAt}>{fullDate(client.createdAt)}</time>
                        {" · "}ใช้ล่าสุด{" "}
                        {client.lastUsedAt ? (
                          <time dateTime={client.lastUsedAt} title={fullDate(client.lastUsedAt)}>
                            {formatWhen(client.lastUsedAt)}
                          </time>
                        ) : (
                          "ยังไม่เคยใช้"
                        )}
                      </p>
                    </div>
                    {confirming === client.clientId ? (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span>เพิกถอนสิทธิ์ {client.name}?</span>
                        <Button
                          variant="destructive"
                          className="h-11 active:scale-[0.97] sm:h-8"
                          disabled={busy}
                          onClick={() => void revoke(client.clientId)}
                        >
                          {busy ? "กำลังเพิกถอน…" : "ยืนยันเพิกถอน"}
                        </Button>
                        <Button
                          variant="outline"
                          className="h-11 active:scale-[0.97] sm:h-8"
                          disabled={busy}
                          onClick={() => setConfirming(null)}
                        >
                          ยกเลิก
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="destructive"
                        className="h-11 active:scale-[0.97] sm:h-8"
                        onClick={() => setConfirming(client.clientId)}
                      >
                        <Trash2Icon />
                        เพิกถอนสิทธิ์
                      </Button>
                    )}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
