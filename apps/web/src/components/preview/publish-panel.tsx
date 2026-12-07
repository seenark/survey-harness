import { Button } from "@survey-harness/ui/components/button";
import { useCallback, useEffect, useState } from "react";

type Publication = {
  pending: { id: string; requestedByLabel: string; createdAt: string } | null;
  versions: { number: number; publishedAt: string }[];
  liveVersion: number | null;
  publicUrl: string;
};
type Status = { publishable: boolean; blockers: string[] };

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
      const res = await fetch(`${base}${path}`, { method: "POST", credentials: "same-origin" });
      if (res.status === 409) {
        const body: { blockers: string[] } = await res.json();
        setError(`Cannot publish: ${body.blockers.join("; ")}`);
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
    return <p className="text-sm text-muted-foreground">{error ?? "Loading…"}</p>;
  }

  const published = publication.liveVersion !== null;

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">Publish</h2>

      {publication.pending ? (
        <div className="rounded-md border border-primary/40 bg-primary/10 p-3 text-sm">
          <p>
            <strong>{publication.pending.requestedByLabel}</strong> asked to publish this form.
            Review the checks below, then confirm.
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
        <div className="text-sm">
          <p className="font-medium">Before you can publish:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {status.blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">All checks pass. Ready to publish.</p>
      )}

      {confirming ? (
        <div className="space-y-2 text-sm">
          <p>
            Publish the current draft as version {(publication.liveVersion ?? 0) + 1}? Respondents
            using the link will see it immediately.
          </p>
          <div className="flex gap-2">
            <Button disabled={busy || !status.publishable} onClick={() => void post("/publish")}>
              {busy ? "Publishing…" : "Confirm publish"}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Button disabled={!status.publishable || busy} onClick={() => setConfirming(true)}>
          {published ? "Publish changes" : "Publish"}
        </Button>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {published ? (
        <div className="space-y-1 border-t pt-3 text-sm">
          <p>
            Live: <strong>version {publication.liveVersion}</strong>
          </p>
          <div className="flex items-center gap-2">
            <a
              href={publication.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="truncate underline"
            >
              {publication.publicUrl}
            </a>
            <Button variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
