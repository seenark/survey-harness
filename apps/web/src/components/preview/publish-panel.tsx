import { Button } from "@survey-harness/ui/components/button";
import { Skeleton } from "@survey-harness/ui/components/skeleton";
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  RocketIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type Publication = {
  pending: { id: string; requestedByLabel: string; createdAt: string } | null;
  versions: { number: number; publishedAt: string }[];
  liveVersion: number | null;
  publicUrl: string;
};
type Status = { publishable: boolean; blockers: { code: string; message: string }[] };

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

export function PublishPanel({ formId }: { formId: string }) {
  const [publication, setPublication] = useState<Publication | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const base = `/api/forms/${encodeURIComponent(formId)}`;

  const refresh = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        getJson<Publication>(`${base}/publication`),
        getJson<Status>(`${base}/status`),
      ]);
      setPublication(p);
      setStatus(s);
    } catch {
      setError("Could not load publish status.");
    }
  }, [base]);

  useEffect(() => {
    void refresh();
    const source = new EventSource(`${base}/events`);
    source.onmessage = () => void refresh();
    return () => source.close();
  }, [base, refresh]);

  async function post(path: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        credentials: "same-origin",
      });
      if (res.status === 409) {
        const body: { blockers: { message: string }[] } = await res.json();
        setError(`Cannot publish: ${body.blockers.map((b) => b.message).join("; ")}`);
      } else if (!res.ok) {
        setError("Request failed. Please try again.");
      }
    } finally {
      setBusy(false);
      setConfirming(false);
      await refresh();
    }
  }

  async function copy() {
    if (!publication) return;
    await navigator.clipboard.writeText(publication.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  if (!publication || !status) {
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    ) : (
      <Skeleton className="h-40 w-full" />
    );
  }

  const published = publication.liveVersion !== null;

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Publish</h2>
        {published ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-xs">
            <span aria-hidden className="size-1.5 rounded-full bg-success" />
            Live · version {publication.liveVersion}
          </span>
        ) : (
          <span className="rounded-full border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            Not published
          </span>
        )}
      </div>

      {publication.pending ? (
        <div className="rounded-md border border-primary/40 bg-primary/10 p-3 text-sm">
          <p className="flex items-start gap-2">
            <RocketIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <strong>{publication.pending.requestedByLabel}</strong> asked to publish this form.
              Review the checks below, then confirm.
            </span>
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={busy}
            onClick={() => void post("/publish/cancel")}
          >
            Dismiss request
          </Button>
        </div>
      ) : null}

      {status.blockers.length > 0 ? (
        <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangleIcon aria-hidden className="size-4 text-warning" />
            Before you can publish:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {status.blockers.map((blocker) => (
              <li key={blocker.code}>{blocker.message}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm">
          <CheckCircle2Icon aria-hidden className="size-4 text-success" />
          All checks pass. Ready to publish.
        </p>
      )}

      {confirming ? (
        <div className="space-y-2 text-sm">
          <p>
            Publish the current Draft as Version {(publication.liveVersion ?? 0) + 1}? Respondents
            using the link will see it immediately.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !status.publishable} onClick={() => void post("/publish")}>
              {busy ? "Publishing…" : "Confirm publish"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button
          size="lg"
          className="w-full"
          disabled={!status.publishable || busy}
          onClick={() => setConfirming(true)}
        >
          <RocketIcon />
          {published ? "Publish changes" : "Publish"}
        </Button>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {published ? (
        <div className="space-y-2 border-t pt-3 text-sm">
          <p className="text-xs text-muted-foreground">Public link</p>
          <div className="flex items-center gap-2">
            <a
              href={publication.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1 text-primary underline-offset-4 hover:underline"
            >
              <span className="truncate">{publication.publicUrl}</span>
              <ExternalLinkIcon aria-hidden className="size-3.5 shrink-0" />
            </a>
            <Button variant="outline" size="sm" className="shrink-0" onClick={() => void copy()}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
