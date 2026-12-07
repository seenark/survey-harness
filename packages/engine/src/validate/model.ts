import type { Form, Question } from "../schema";
import { walkQuestions } from "../tree";

export type QInfo = {
  q: Question;
  /** Position in document order. */
  index: number;
  parentId: string | undefined;
  /** Ids of all ancestors, nearest first. */
  ancestors: string[];
};

export type Model = { list: QInfo[]; byId: Map<string, QInfo> };

export type OptionLike = { value: string; show_if?: string };

export function optionsOf(q: Question): OptionLike[] | undefined {
  const o = (q as unknown as Record<string, unknown>).options;
  return Array.isArray(o) ? (o as OptionLike[]) : undefined;
}

export function buildModel(form: Form): Model {
  const list: QInfo[] = [];
  const byId = new Map<string, QInfo>();
  walkQuestions(form, (q, parent) => {
    const p = parent ? byId.get(parent.id) : undefined;
    const info: QInfo = {
      q,
      index: list.length,
      parentId: parent?.id,
      ancestors: p ? [p.q.id, ...p.ancestors] : [],
    };
    list.push(info);
    if (!byId.has(q.id)) byId.set(q.id, info);
  });
  return { list, byId };
}

/** Levenshtein distance. */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Closest candidate by edit distance (first wins ties); undefined when there are none. */
export function nearest(target: string, candidates: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const c of candidates) {
    const d = editDistance(target, c);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}
