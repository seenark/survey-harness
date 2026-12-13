import { Button } from "@survey-harness/ui/components/button";
import { Undo2Icon } from "lucide-react";

import { formatWhen, fullDate } from "@/lib/format";
import type { HistoryItem } from "@/lib/history";
import { formatActivity, formatOperation, OPERATION_TYPES } from "@/lib/messages";

const When = ({ at }: { at: string }) => (
  <time dateTime={at} title={fullDate(at)}>
    {formatWhen(at)}
  </time>
);

type Props = {
  items: HistoryItem[];
  titles: Map<string, string>;
  onRevert: (number: number) => void;
};

// Operation kinds are already spelled out by the Revision itself.
const extraActivity = (item: Extract<HistoryItem, { kind: "revision" }>) =>
  item.activity.filter((a) => !(OPERATION_TYPES as readonly string[]).includes(a.kind));

export function Timeline({ items, titles, onRevert }: Props) {
  const latest = items.find((i) => i.kind === "revision")?.number;
  return (
    <ol className="relative ml-2 space-y-4 border-l pl-5">
      {items.map((item) => {
        return item.kind === "activity" ? (
          <li key={item.activity.id} className="relative text-xs text-muted-foreground">
            <span
              aria-hidden
              className="absolute top-1.5 -left-[23px] size-1.5 rounded-full bg-border ring-4 ring-background"
            />
            {formatActivity(item.activity, titles)} · <When at={item.activity.createdAt} />
          </li>
        ) : (
          <li key={`r${item.number}`} className="relative text-sm">
            <span
              aria-hidden
              className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-primary ring-4 ring-background"
            />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">
                  การแก้ไขครั้งที่ {item.number}
                  {item.publishedAsVersion !== null ? (
                    <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-normal text-primary">
                      เผยแพร่เป็น v{item.publishedAsVersion}
                    </span>
                  ) : null}
                </p>
                <p className="mt-0.5 text-muted-foreground">
                  {item.operations.map((op) => formatOperation(op, titles)).join(" · ")}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {item.authorKind === "ai" ? `AI · ${item.authorLabel}` : item.authorLabel} ·{" "}
                  <When at={item.createdAt} />
                </p>
                {extraActivity(item).length > 0 ? (
                  <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                    {extraActivity(item).map((a) => (
                      <li key={a.id}>{formatActivity(a, titles)}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {item.number === latest ? null : (
                <Button
                  variant="outline"
                  size="xs"
                  className="shrink-0"
                  onClick={() => onRevert(item.number)}
                >
                  <Undo2Icon />
                  ย้อนกลับมาที่นี่
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
