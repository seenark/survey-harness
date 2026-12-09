import type { Form } from "@survey-harness/engine";
import { defaultTheme } from "@survey-harness/engine";
import { Button } from "@survey-harness/ui/components/button";
import { Skeleton } from "@survey-harness/ui/components/skeleton";
import { ImageIcon, UploadIcon } from "lucide-react";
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
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    ) : (
      <Skeleton className="h-48 w-full" />
    );
  }

  const theme = { ...defaultTheme, ...document.theme };
  const swatches = [
    ["Brand", theme.brandColor],
    ["Text", theme.textColor],
    ["Background", theme.background],
  ] as const;

  return (
    <section className="space-y-5 rounded-lg border bg-card p-4">
      <div>
        <h2 className="text-sm font-medium">Branding</h2>
        <p className="text-xs text-muted-foreground">
          Ask your AI to change colours, corners, the welcome or the ending.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">Theme</h3>
        <ul className="grid gap-2 sm:grid-cols-3">
          {swatches.map(([label, color]) => (
            <li key={label} className="flex items-center gap-2.5 rounded-md border p-2 text-xs">
              <span
                className="size-8 shrink-0 rounded-md border"
                style={{ backgroundColor: color }}
                aria-hidden
              />
              <span className="min-w-0">
                <span className="block font-medium">{label}</span>
                <span className="block font-mono text-muted-foreground">{color}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Corners: {theme.roundness}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">Logo</h3>
        <div className="flex flex-wrap items-center gap-3">
          {document.logo ? (
            <img
              src={`/api/public/logos/${document.logo.fileId}`}
              alt="Current logo"
              className="h-12 w-auto max-w-32 rounded-md border bg-background object-contain p-1"
            />
          ) : (
            <span className="flex h-12 items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground">
              <ImageIcon aria-hidden className="size-4" />
              No logo
            </span>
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
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <UploadIcon />
            {busy ? "Uploading…" : document.logo ? "Replace logo" : "Upload logo"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 2 MB.</p>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-md border p-2.5">
          <dt className="text-xs text-muted-foreground">Welcome screen</dt>
          <dd>{document.welcome ? document.welcome.title : "None"}</dd>
        </div>
        <div className="rounded-md border p-2.5">
          <dt className="text-xs text-muted-foreground">Ending screen</dt>
          <dd>{document.ending ? document.ending.title : "None"}</dd>
        </div>
      </dl>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
