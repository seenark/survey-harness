import { Button } from "@survey-harness/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { HistoryIcon, Undo2Icon } from "lucide-react";
import { useState } from "react";

import { formatOperation } from "@/lib/messages";
import { formatWhen, fullDate } from "@/lib/format";
import { revertRevision, type RevisionItem } from "@/lib/preview";

type Props = {
  formId: string;
  revisions: RevisionItem[];
  onChanged: () => void;
};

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
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HistoryIcon />
          </EmptyMedia>
          <EmptyTitle>No revisions yet</EmptyTitle>
          <EmptyDescription>
            Every change to the Draft is saved as a Revision you can restore.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const latest = revisions[0]!.number;
  return (
    <div>
      {error ? (
        <p role="alert" className="mb-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <ol className="divide-y rounded-lg border bg-card">
        {revisions.map((r) => (
          <li
            key={r.number}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
          >
            <div className="min-w-0">
              <p>
                <span className="mr-1.5 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                  #{r.number}
                </span>
                {r.operations.map(formatOperation).join(" · ")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {r.authorLabel} ·{" "}
                <time dateTime={r.createdAt} title={fullDate(r.createdAt)}>
                  {formatWhen(r.createdAt)}
                </time>
              </p>
            </div>
            {r.number === latest ? (
              <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                Current
              </span>
            ) : confirming === r.number ? (
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-xs">Restore this Revision?</span>
                <Button variant="destructive" size="xs" onClick={() => void revert(r.number)}>
                  Confirm
                </Button>
                <Button variant="ghost" size="xs" onClick={() => setConfirming(null)}>
                  Cancel
                </Button>
              </span>
            ) : (
              <Button variant="outline" size="xs" onClick={() => setConfirming(r.number)}>
                <Undo2Icon />
                Revert
              </Button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
