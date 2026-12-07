import type { ActivityEntry } from "@/lib/preview";

export function ActivityTab({ entries }: { entries: ActivityEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>;
  }
  return (
    <ol className="divide-y border">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-baseline justify-between gap-4 px-3 py-2 text-sm">
          <span>{entry.message}</span>
          <time className="shrink-0 text-xs text-muted-foreground" dateTime={entry.createdAt}>
            {new Date(entry.createdAt).toLocaleTimeString()}
          </time>
        </li>
      ))}
    </ol>
  );
}
