import { AlertTriangleIcon, CheckCircle2Icon, CircleDashedIcon, XCircleIcon } from "lucide-react";

import type { DraftStatus } from "@/lib/preview";

type Tone = "ok" | "error" | "warn" | "muted";

const TONES: Record<Tone, { box: string; icon: string; Icon: typeof XCircleIcon }> = {
  ok: {
    box: "border-success/40 bg-success/10",
    icon: "text-success",
    Icon: CheckCircle2Icon,
  },
  error: {
    box: "border-destructive/40 bg-destructive/10",
    icon: "text-destructive",
    Icon: XCircleIcon,
  },
  warn: {
    box: "border-warning/40 bg-warning/10",
    icon: "text-warning",
    Icon: AlertTriangleIcon,
  },
  muted: {
    box: "border-border bg-muted",
    icon: "text-muted-foreground",
    Icon: CircleDashedIcon,
  },
};

function Badge({ tone, children }: { tone: Tone; children: string }) {
  const { box, icon, Icon } = TONES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium text-foreground ${box}`}
    >
      <Icon aria-hidden className={`size-3.5 ${icon}`} />
      {children}
    </span>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function StatusBadges({ status }: { status: DraftStatus | null }) {
  if (!status) return <Badge tone="muted">Checking…</Badge>;
  const errors = status.issues.filter((i) => i.severity === "error").length;
  const warnings = status.issues.filter((i) => i.severity === "warning").length;
  const total = status.tests.results.length;
  const passing = status.tests.results.filter((r) => r.passed).length;
  const uncovered = status.tests.uncoveredConditions.length;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge tone={errors > 0 ? "error" : "ok"}>{plural(errors, "error")}</Badge>
      <Badge tone={warnings > 0 ? "warn" : "muted"}>{plural(warnings, "warning")}</Badge>
      <Badge tone={total === 0 ? "muted" : passing === total ? "ok" : "error"}>
        {`tests ${passing}/${total} passing`}
      </Badge>
      <Badge tone={uncovered > 0 ? "warn" : "ok"}>{`${uncovered} uncovered`}</Badge>
    </div>
  );
}
