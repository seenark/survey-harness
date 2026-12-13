import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@survey-harness/ui/components/empty";
import { ActivityIcon } from "lucide-react";

import { formatActivity } from "@/lib/messages";
import { formatWhen, fullDate } from "@/lib/format";
import type { ActivityEntry } from "@/lib/preview";

export function ActivityTab({ entries }: { entries: ActivityEntry[] }) {
  if (entries.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ActivityIcon />
          </EmptyMedia>
          <EmptyTitle>ยังไม่มีกิจกรรม</EmptyTitle>
          <EmptyDescription>การแก้ไขที่ AI ทำกับฉบับร่างนี้จะแสดงที่นี่ทันที</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ol className="relative ml-2 space-y-4 border-l pl-5">
      {entries.map((entry) => (
        <li key={entry.id} className="relative text-sm">
          <span
            aria-hidden
            className="absolute top-1.5 -left-[25px] size-2 rounded-full bg-primary ring-4 ring-background"
          />
          <p>{formatActivity(entry)}</p>
          <time
            className="text-xs text-muted-foreground"
            dateTime={entry.createdAt}
            title={fullDate(entry.createdAt)}
          >
            {formatWhen(entry.createdAt)}
          </time>
        </li>
      ))}
    </ol>
  );
}
