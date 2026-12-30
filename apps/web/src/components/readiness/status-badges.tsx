import { AlertTriangleIcon, CheckCircle2Icon, CircleDashedIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { DraftStatus } from "@/lib/form-live";

const base =
  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** The single readiness label of a Form: one press opens the readiness sheet. */
export function ReadinessLabel({
  status,
  liveVersion,
  onClick,
}: {
  status: DraftStatus | null;
  liveVersion: number | null;
  onClick: () => void;
}) {
  let tone = "border-border bg-muted";
  let icon: ReactNode = <CircleDashedIcon aria-hidden className="size-3.5 text-muted-foreground" />;
  let text = "กำลังตรวจ…";
  if (status && !status.publishable) {
    tone = "border-warning/40 bg-warning/10";
    icon = <AlertTriangleIcon aria-hidden className="size-3.5 text-warning" />;
    text = `ติดอยู่ ${status.blockers.length} เรื่อง`;
  } else if (status) {
    tone = "border-success/40 bg-success/10";
    icon = <CheckCircle2Icon aria-hidden className="size-3.5 text-success" />;
    text = "พร้อมเผยแพร่";
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <button type="button" onClick={onClick} className={`${base} ${tone}`}>
        {icon}
        {text}
      </button>
      {liveVersion !== null ? (
        <button type="button" onClick={onClick} className={`${base} border-border bg-card`}>
          <span aria-hidden className="size-1.5 rounded-full bg-success" />v{liveVersion}
        </button>
      ) : null}
    </span>
  );
}
