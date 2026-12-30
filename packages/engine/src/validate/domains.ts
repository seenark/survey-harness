import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { compileCondition, walkExpr } from "../conditions";
import { answerKind, RATING_DEFAULT_SCALE, type AnswerValue, type Question } from "../schema";
import { optionsOf, type Model, type QInfo } from "./model";

/**
 * Values to try for one question when looking for answers that show an item.
 * `exact`: every answer a respondent can give makes every Condition reading the question come out
 * like one of these values (or unset). Anything not proven so must be `false`.
 */
export type Domain = { values: AnswerValue[]; exact: boolean };

/** Above this many options only some selections are tried. */
const MAX_SUBSET_OPTIONS = 10;
/** Numbers scaled beyond this lose the precision needed to step between them. */
const MAX_SCALED = 1e12;
const OTHER = "__other__";

const EQUALITY: Record<string, true> = { "_==_": true, "_!=_": true };
const ORDER: Record<string, true> = { "_<_": true, "_<=_": true, "_>_": true, "_>=_": true };

type NumberQuestion = Extract<Question, { type: "number" }>;

export type DomainOf = (info: QInfo) => Domain;

export function witnessDomains(model: Model, sources: readonly string[]): DomainOf {
  const nums = new Map<string, Set<number>>();
  const strs = new Map<string, Set<string>>();
  /** Read by a Condition shape that is not modelled here. */
  const opaque = new Set<string>();
  /** Compared with <, <=, > or >=. */
  const ordered = new Set<string>();
  /** Union-find over questions compared with each other. */
  const parent = new Map<string, string>();

  const find = (id: string): string => {
    const p = parent.get(id);
    return p === undefined || p === id ? id : find(p);
  };
  const relate = (a: string, b: string) => {
    for (const id of [a, b]) if (!parent.has(id)) parent.set(id, id);
    parent.set(find(a), find(b));
  };
  const add = <V>(map: Map<string, Set<V>>, id: string, v: V) => {
    const set = map.get(id);
    if (set) set.add(v);
    else map.set(id, new Set([v]));
  };
  const kindOf = (id: string) => {
    const info = model.byId.get(id);
    return info && answerKind(info.q);
  };
  const nameOf = (e: Expr) => (e.exprKind.case === "identExpr" ? e.exprKind.value.name : undefined);

  const literal = (id: string, e: Expr): boolean => {
    if (e.exprKind.case !== "constExpr") return false;
    const c = e.exprKind.value.constantKind;
    const kind = kindOf(id);
    if (kind === "bool") return c.case === "boolValue";
    if (kind === "number") {
      if (c.case !== "int64Value" && c.case !== "uint64Value" && c.case !== "doubleValue") {
        return false;
      }
      add(nums, id, Number(c.value));
      return true;
    }
    if (kind !== "string" || c.case !== "stringValue") return false;
    add(strs, id, c.value);
    return true;
  };

  /** True when the comparison is one the domains below stand for. */
  const compare = (fn: string, a: Expr, b: Expr): boolean => {
    const left = nameOf(a);
    const right = nameOf(b);
    if (fn === "@in") {
      if (left !== undefined && b.exprKind.case === "listExpr") {
        return b.exprKind.value.elements.every((e) => literal(left, e));
      }
      if (right === undefined || kindOf(right) !== "list") return false;
      if (left !== undefined) {
        if (kindOf(left) !== "string" || !optionsOf(model.byId.get(right)!.q)) return false;
        relate(left, right);
        return true;
      }
      const c = a.exprKind.case === "constExpr" ? a.exprKind.value.constantKind : undefined;
      if (c?.case !== "stringValue") return false;
      add(strs, right, c.value);
      return true;
    }
    if (!EQUALITY[fn] && !ORDER[fn]) return false;
    if (ORDER[fn]) {
      for (const id of [left, right]) if (id !== undefined) ordered.add(id);
    }
    if (left !== undefined && right !== undefined) {
      const kind = kindOf(left);
      if (kind !== kindOf(right) || (kind !== "number" && kind !== "string" && kind !== "bool")) {
        return false;
      }
      relate(left, right);
      return true;
    }
    if (left !== undefined) return literal(left, b);
    return right !== undefined && literal(right, a);
  };

  const read = (e: Expr): void => {
    if (e.exprKind.case === "callExpr" && !e.exprKind.value.target) {
      const { function: fn, args } = e.exprKind.value;
      if (fn === "_&&_" || fn === "_||_" || fn === "!_") return args.forEach(read);
      if (fn === "has" && args.length === 1 && nameOf(args[0]!) !== undefined) return;
      if (args.length === 2 && compare(fn, args[0]!, args[1]!)) return;
    }
    walkExpr(e, (n) => {
      const id = nameOf(n);
      if (id !== undefined) opaque.add(id);
    });
  };
  for (const source of sources) {
    const r = compileCondition(source);
    if (r.ok) read(r.condition.ast);
  }

  /** The questions compared with `id`, directly or through others, including itself. */
  const group = (id: string): Question[] => {
    const root = find(id);
    const ids = parent.has(id) ? [...parent.keys()].filter((k) => find(k) === root) : [id];
    return ids.map((k) => model.byId.get(k)!.q);
  };

  const numberDomain = (q: NumberQuestion): Domain => {
    const members = group(q.id);
    const free = members.filter((m): m is NumberQuestion => m.type === "number");
    const critical = new Set<number>();
    for (const m of members) {
      for (const n of nums.get(m.id) ?? []) critical.add(n);
      for (const n of wholeRange(m) ?? []) critical.add(n);
    }
    for (const m of free) {
      if (m.min !== undefined) critical.add(m.min);
      if (m.max !== undefined) critical.add(m.max);
    }
    const { points, exact } = pointsAround(
      [...critical].sort((a, b) => a - b),
      free.length,
      q.decimals,
    );
    return {
      values: points.filter(
        (v) =>
          onGrid(v, q.decimals) &&
          (q.min === undefined || v >= q.min) &&
          (q.max === undefined || v <= q.max),
      ),
      exact: exact && !opaque.has(q.id) && free.every((m) => m.decimals === q.decimals),
    };
  };

  const stringDomain = (q: Question): Domain => {
    const members = group(q.id);
    const seeds = new Set<string>();
    for (const m of members) {
      for (const s of strs.get(m.id) ?? []) seeds.add(s);
      for (const o of optionsOf(m) ?? []) seeds.add(o.value);
    }
    // Order between free strings is only sampled, so never exact.
    const sampled = members.some((m) => ordered.has(m.id));
    const free = members.filter((m) => answerKind(m) === "string" && !optionsOf(m));
    if (sampled) {
      for (const m of free) for (const s of orderedSeeds(m)) seeds.add(s);
      const near = [...seeds].flatMap(neighbours);
      for (const n of near) seeds.add(n);
    }
    // One value unlike every other per compared question, so they can all differ.
    for (let i = 0, added = 0; added < free.length; i++) {
      const fresh = `${OTHER}${i}`;
      if (seeds.has(fresh)) continue;
      seeds.add(fresh);
      added++;
    }
    return {
      values: [...seeds].filter((s) => inDateRange(q, s)),
      exact: !sampled && !opaque.has(q.id),
    };
  };

  return ({ q }) => {
    const options = optionsOf(q)?.map((o) => o.value);
    switch (answerKind(q)) {
      case "bool":
        return { values: [true, false], exact: true };
      case "map": {
        if (q.type !== "matrix") return { values: [], exact: false };
        // Only has() can read a matrix, so one answered value stands for all of them.
        const value = { [q.rows[0]!.value]: q.columns[0]!.value };
        return { values: [value], exact: !opaque.has(q.id) };
      }
      case "list": {
        const named = [...(strs.get(q.id) ?? [])];
        if (!options) {
          return {
            values: [[OTHER], ...named.map((s) => [s])],
            exact: named.length === 0 && !opaque.has(q.id),
          };
        }
        const limits = q.type === "multi_choice" ? q : undefined;
        const full = options.length <= MAX_SUBSET_OPTIONS;
        const tried = full
          ? options
          : [...new Set([...named.filter((s) => options.includes(s)), ...options])].slice(
              0,
              MAX_SUBSET_OPTIONS,
            );
        const min = Math.max(1, limits?.minSelections ?? 1);
        const max = limits?.maxSelections ?? options.length;
        return { values: selections(tried, options, min, max), exact: full };
      }
      case "number": {
        if (q.type === "number") return numberDomain(q);
        return { values: wholeRange(q)!, exact: true };
      }
      case "string":
        return options ? { values: options, exact: true } : stringDomain(q);
    }
  };
}

/** Every answer of a question whose numbers are a short fixed range. */
function wholeRange(q: Question): number[] | undefined {
  if (q.type === "nps") return Array.from({ length: 11 }, (_, i) => i);
  if (q.type === "rating") {
    return Array.from({ length: q.scale ?? RATING_DEFAULT_SCALE }, (_, i) => i + 1);
  }
  return undefined;
}

const onGrid = (v: number, decimals: number | undefined) =>
  decimals === undefined || Number.isInteger(Number((v * 10 ** decimals).toPrecision(12)));

/**
 * The critical numbers plus at least `count` points in every gap between them and beyond both ends
 * (all of them when a gap holds fewer), so `count` compared answers can take any relative order.
 */
function pointsAround(
  critical: readonly number[],
  count: number,
  decimals: number | undefined,
): { points: number[]; exact: boolean } {
  const scale = decimals === undefined ? 1 : 10 ** decimals;
  const safe = critical.filter((c) => Math.abs(c) * scale < MAX_SCALED);
  let exact = safe.length === critical.length;
  if (safe.length === 0) return { points: Array.from({ length: count }, (_, i) => i), exact };

  const points = [...safe];
  for (let i = 0; i <= safe.length; i++) {
    const lo = safe[i - 1] ?? -Infinity;
    const hi = safe[i] ?? Infinity;
    if (decimals === undefined) {
      for (let j = 1; j <= count; j++) {
        const v =
          lo === -Infinity ? hi - j : hi === Infinity ? lo + j : lo + ((hi - lo) * j) / (count + 1);
        if (v > lo && v < hi) points.push(v);
        else exact = false;
      }
    } else {
      let n = lo === -Infinity ? Math.ceil(hi * scale) - count - 1 : Math.floor(lo * scale);
      for (let found = 0; found <= count && n / scale < hi; n++) {
        if (n / scale <= lo) continue;
        points.push(n / scale);
        found++;
      }
    }
  }
  return { points, exact };
}

/** Selections of the `tried` options within the limits, topped up with other options to reach `min`. */
function selections(
  tried: readonly string[],
  options: readonly string[],
  min: number,
  max: number,
): string[][] {
  const others = options.filter((o) => !tried.includes(o));
  const out: string[][] = [];
  for (let mask = 0; mask < 1 << tried.length; mask++) {
    const picked = tried.filter((_, i) => mask & (1 << i));
    picked.push(...others.slice(0, Math.max(0, min - picked.length)));
    if (picked.length >= min && picked.length <= max) out.push(picked);
  }
  return out;
}

/** Starting points for comparing free strings by order. */
function orderedSeeds(q: Question): string[] {
  if (q.type !== "datetime") return ["a", "b"];
  if (q.mode === "time") return ["09:00", "10:00"];
  const time = q.mode === "date" ? "" : "T09:00";
  return ["2000-01-01", q.minDate, q.maxDate].flatMap((d) => (d ? [`${d}${time}`] : []));
}

/** Strings just before and after `s`: a day or a minute for dates and times. */
function neighbours(s: string): string[] {
  const out: string[] = [];
  const date = /^\d{4}-\d{2}-\d{2}/.exec(s)?.[0];
  const day = date === undefined ? NaN : Date.parse(`${date}T00:00:00Z`);
  if (!Number.isNaN(day)) {
    for (const step of [-1, 1]) {
      const next = new Date(day + step * 86_400_000).toISOString().slice(0, 10);
      out.push(next + s.slice(10));
    }
  }
  const clock = /(?<=^|T)(\d{2}):(\d{2})/.exec(s);
  if (clock) {
    for (const step of [-1, 1]) {
      const at = Number(clock[1]) * 60 + Number(clock[2]) + step;
      if (at < 0 || at >= 1440) continue;
      const hhmm = [Math.floor(at / 60), at % 60].map((n) => String(n).padStart(2, "0")).join(":");
      out.push(s.slice(0, clock.index) + hhmm + s.slice(clock.index + 5));
    }
  }
  if (out.length === 0) out.push("0", `${s}0`);
  return out;
}

function inDateRange(q: Question, s: string): boolean {
  if (q.type !== "datetime" || q.mode === "time" || !/^\d{4}-\d{2}-\d{2}/.test(s)) return true;
  const date = s.slice(0, 10);
  return (
    (q.minDate === undefined || date >= q.minDate) && (q.maxDate === undefined || date <= q.maxDate)
  );
}
