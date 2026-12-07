import type { Form } from "@survey-harness/engine";
import { defaultTheme } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import { useCallback, useEffect, useRef, useState } from "react";

const LOGO_TYPES = "image/png,image/jpeg,image/webp";
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

async function loadDocument(formId: string): Promise<Form> {
  const res = await fetch(`/api/forms/${encodeURIComponent(formId)}`, {
    credentials: "same-origin",
  });
  if (!res.ok) throw new Error(`Could not load the form (${res.status})`);
  return ((await res.json()) as { document: Form }).document;
}

/** Current look of the Draft (theme, logo, welcome, ending) and a logo upload; the AI sets the rest. */
export function BrandingPanel({ formId }: { formId: string }) {
  const [document, setDocument] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setDocument(await loadDocument(formId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the form");
    }
  }, [formId]);

  useEffect(() => {
    void refresh();
    const source = new EventSource(`/api/forms/${encodeURIComponent(formId)}/events`);
    source.onmessage = (event) => {
      try {
        if ((JSON.parse(event.data) as { type?: string }).type === "draft_changed") void refresh();
      } catch {
        // ignore non-JSON frames
      }
    };
    return () => source.close();
  }, [formId, refresh]);

  async function upload(file: File) {
    setError(null);
    if (file.size > LOGO_MAX_BYTES) {
      setError("The logo must be 2 MB or smaller.");
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch(`/api/forms/${encodeURIComponent(formId)}/logo`, {
        method: "POST",
        body,
        credentials: "same-origin",
      });
      if (!res.ok) {
        const message = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
        throw new Error(message ?? `Upload failed (${res.status})`);
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  if (!document) {
    return <p className="text-sm text-muted-foreground">{error ?? "Loading…"}</p>;
  }

  const theme = { ...defaultTheme, ...document.theme };
  const swatches = [
    ["Brand", theme.brandColor],
    ["Text", theme.textColor],
    ["Background", theme.background],
  ] as const;

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">Branding</h2>

      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {swatches.map(([label, color]) => (
          <span key={label} className="flex items-center gap-1.5">
            <span
              className="inline-block size-5 rounded border"
              style={{ backgroundColor: color }}
              aria-hidden
            />
            {label} {color}
          </span>
        ))}
        <span>Corners: {theme.roundness}</span>
      </div>

      <div className="flex items-center gap-3">
        {document.logo ? (
          <img
            src={`/api/public/logos/${document.logo.fileId}`}
            alt="Current logo"
            className="h-10 w-auto max-w-32 rounded border object-contain"
          />
        ) : (
          <span className="text-sm text-muted-foreground">No logo</span>
        )}
        <input
          ref={input}
          type="file"
          accept={LOGO_TYPES}
          className="sr-only"
          aria-label="Upload logo"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : document.logo ? "Replace logo" : "Upload logo"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 2 MB.</p>

      <dl className="space-y-1 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Welcome screen</dt>
          <dd>{document.welcome ? document.welcome.title : "None"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Ending screen</dt>
          <dd>{document.ending ? document.ending.title : "None"}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        Ask your AI to change colours, corners, the welcome or the ending.
      </p>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
