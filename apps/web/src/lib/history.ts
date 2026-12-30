import type { ActivityEntry } from "@/lib/form-live";
import { OPERATION_TYPES } from "@/lib/messages";

export type HistoryOperation = { type: string; ids: string[]; detail?: Record<string, unknown> };

export type HistoryItem = (
  | {
      kind: "revision";
      number: number;
      authorKind: "ai" | "admin";
      authorLabel: string;
      operations: HistoryOperation[];
      createdAt: string;
      publishedAsVersion: number | null;
      activity: ActivityEntry[];
    }
  | { kind: "activity"; activity: ActivityEntry }
) & {
  /** Titles the items had when this entry was recorded, by id. */
  titles: Record<string, string>;
};

/** A Revision's activity that its own Operations line does not already say. */
export const extraActivity = (item: { activity: ActivityEntry[] }) =>
  item.activity.filter(
    (a) => a.kind !== "revert" && !(OPERATION_TYPES as readonly string[]).includes(a.kind),
  );

const base = (id: string) => `/api/forms/${encodeURIComponent(id)}`;

export async function fetchHistory(id: string): Promise<HistoryItem[]> {
  const res = await fetch(`${base(id)}/history`, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`GET history failed: ${res.status}`);
  const body: { items: HistoryItem[] } = await res.json();
  return body.items;
}

export async function revertToRevision(id: string, number: number): Promise<number> {
  const res = await fetch(`${base(id)}/revisions/${number}/revert`, {
    method: "POST",
    credentials: "same-origin",
  });
  if (!res.ok) throw new Error(`POST revert failed: ${res.status}`);
  const body: { revision: number } = await res.json();
  return body.revision;
}
