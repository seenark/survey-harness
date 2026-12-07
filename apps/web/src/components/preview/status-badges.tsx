import type { DraftStatus } from "@/lib/preview";

function Badge({ tone, children }: { tone: "ok" | "error" | "warn" | "muted"; children: string }) {
  const tones = {
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    error: "border-destructive/40 bg-destructive/10 text-destructive",
    warn: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    muted: "border-border bg-muted text-muted-foreground",
  };
  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}
    >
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
