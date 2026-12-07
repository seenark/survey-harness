import { Button } from "@survey-harness/ui/components/button";
import { useState } from "react";

import { revertRevision, type RevisionItem } from "@/lib/preview";

type Props = { formId: string; revisions: RevisionItem[]; onChanged: () => void };

export function RevisionsTab({ formId, revisions, onChanged }: Props) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const revert = async (number: number) => {
    setError(null);
    try {
      await revertRevision(formId, number);
      setConfirming(null);
      onChanged();
    } catch {
      setError("Could not revert.");
    }
  };

  if (revisions.length === 0) {
    return <p className="text-sm text-muted-foreground">No revisions yet.</p>;
  }
  const latest = revisions[0]!.number;
  return (
    <div>
      {error ? <p className="mb-2 text-xs text-destructive">{error}</p> : null}
      <ol className="divide-y border">
        {revisions.map((r) => (
          <li key={r.number} className="flex items-center justify-between gap-4 px-3 py-2 text-sm">
            <div className="min-w-0">
              <p>
                <span className="font-mono text-xs text-muted-foreground">#{r.number}</span>{" "}
                {r.summary}
              </p>
              <p className="text-xs text-muted-foreground">
                {r.authorLabel} · {new Date(r.createdAt).toLocaleString()}
              </p>
            </div>
            {r.number === latest ? (
              <span className="shrink-0 text-xs text-muted-foreground">Current</span>
            ) : confirming === r.number ? (
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-xs">Restore this version?</span>
                <Button variant="destructive" size="xs" onClick={() => void revert(r.number)}>
                  Confirm
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setConfirming(null)}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button variant="outline" size="xs" onClick={() => setConfirming(r.number)}>
                Revert
              </Button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
