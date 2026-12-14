import { isQuestion, type Form, type Item, type Question } from "../schema";
import { walkSectionItems } from "../tree";

export type QInfo = {
  q: Question;
  /** Position in document order among questions. */
  index: number;
  /** The parent question, if the parent is one. */
  parentId: string | undefined;
  /** Ids of everything containing the question (questions, groups, rows, then its section), nearest first. */
  ancestors: string[];
};

/** A section or non-question item whose `show_if` can hide questions. */
export type Gate = {
  id: string;
  kind: "section" | Exclude<Item["type"], Question["type"]>;
  show_if: string;
  /** Number of questions before it in document order. */
  index: number;
  /** Same as `QInfo.ancestors`. */
  ancestors: string[];
};

export type Model = { list: QInfo[]; byId: Map<string, QInfo>; gates: Gate[] };

export type OptionLike = { value: string; show_if?: string };

export function optionsOf(q: Question): OptionLike[] | undefined {
  const o = (q as unknown as Record<string, unknown>).options;
  return Array.isArray(o) ? (o as OptionLike[]) : undefined;
}

/** Every Condition source on a question: its show_if, required_if and option show_ifs. */
export function conditionSites(q: Question): string[] {
  const out: string[] = [];
  if (q.show_if !== undefined) out.push(q.show_if);
  if (q.required_if !== undefined) out.push(q.required_if);
  for (const o of optionsOf(q) ?? []) if (o.show_if !== undefined) out.push(o.show_if);
  return out;
}

export function buildModel(form: Form): Model {
  const list: QInfo[] = [];
  const byId = new Map<string, QInfo>();
  const gates: Gate[] = [];
  const ancestorsOf = new Map<string, string[]>();
  for (const section of form.sections) {
    if (section.show_if !== undefined) {
      gates.push({
        id: section.id,
        kind: "section",
        show_if: section.show_if,
        index: list.length,
        ancestors: [],
      });
    }
    walkSectionItems(section, (item, { parent }) => {
      const ancestors = parent ? [parent.id, ...(ancestorsOf.get(parent.id) ?? [])] : [section.id];
      ancestorsOf.set(item.id, ancestors);
      if (isQuestion(item)) {
        const info: QInfo = {
          q: item,
          index: list.length,
          parentId: parent && isQuestion(parent) ? parent.id : undefined,
          ancestors,
        };
        list.push(info);
        if (!byId.has(item.id)) byId.set(item.id, info);
      } else if (item.show_if !== undefined) {
        gates.push({
          id: item.id,
          kind: item.type,
          show_if: item.show_if,
          index: list.length,
          ancestors,
        });
      }
    });
  }
  return { list, byId, gates };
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
