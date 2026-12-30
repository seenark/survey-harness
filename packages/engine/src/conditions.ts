import {
  CelScalar,
  celEnv,
  celFunc,
  isCelError,
  listType,
  parse,
  plan,
  type CelFunc,
  type CelInput,
} from "@bufbuild/cel";
import { create } from "@bufbuild/protobuf";
import { Expr_IdentSchema, type Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import type { Answers } from "./schema";

export type ConditionError = {
  message: string;
  /** 1-based; 0 when the parser gave no position. */
  line: number;
  column: number;
};

export type Condition = {
  readonly source: string;
  /** Standard CEL AST of the source as written (`has(q_x)` is still a call). */
  readonly ast: Expr;
  /** Every identifier the Condition reads, once each, in order of appearance. */
  readonly references: readonly string[];
};

export type CompileResult =
  | { ok: true; condition: Condition }
  | { ok: false; error: ConditionError };

/** Calls `visit` on every node of the expression, parents before children. */
export function walkExpr(expr: Expr, visit: (node: Expr) => void): void {
  visit(expr);
  const kind = expr.exprKind;
  switch (kind.case) {
    case "selectExpr":
      if (kind.value.operand) walkExpr(kind.value.operand, visit);
      break;
    case "callExpr":
      if (kind.value.target) walkExpr(kind.value.target, visit);
      for (const a of kind.value.args) walkExpr(a, visit);
      break;
    case "listExpr":
      for (const e of kind.value.elements) walkExpr(e, visit);
      break;
    case "structExpr":
      for (const entry of kind.value.entries) {
        if (entry.keyKind.case === "mapKey") walkExpr(entry.keyKind.value, visit);
        if (entry.value) walkExpr(entry.value, visit);
      }
      break;
    case "comprehensionExpr": {
      const c = kind.value;
      for (const e of [c.iterRange, c.accuInit, c.loopCondition, c.loopStep, c.result]) {
        if (e) walkExpr(e, visit);
      }
      break;
    }
    default:
      break;
  }
}

const HAS_PREFIX = "__has_";

/**
 * Validation rules do arithmetic over answers, which are JS numbers and therefore CEL doubles.
 * CEL refuses double + int, so rules run with every number as a double: int literals become
 * doubles and `size()` is replaced by `__size`, which returns a double.
 */
const SIZE = "__size";
const nums = (n: number) => Array<typeof CelScalar.DOUBLE>(n).fill(CelScalar.DOUBLE);
const rangeFuncs = (name: "max" | "min", pick: (...v: number[]) => number): CelFunc[] =>
  [2, 3, 4, 5, 6].map((n) =>
    celFunc(name, nums(n), CelScalar.DOUBLE, ((...v: number[]) => pick(...v)) as never),
  );
const ruleFuncs: CelFunc[] = [
  celFunc(SIZE, [CelScalar.STRING], CelScalar.DOUBLE, (s) => [...s].length),
  celFunc(SIZE, [listType(CelScalar.DYN)], CelScalar.DOUBLE, (l) => l.size),
  ...rangeFuncs("max", Math.max),
  ...rangeFuncs("min", Math.min),
];
const envs = { condition: celEnv(), rule: celEnv({ funcs: ruleFuncs }) };

/** Rewrites a parsed rule in place into the all-double form described above; `a.f(b)` and `f(a, b)` both reach `f`. */
function normalizeRule(expr: Expr): void {
  walkExpr(expr, (n) => {
    const k = n.exprKind;
    if (k.case === "constExpr") {
      const c = k.value.constantKind;
      if (c.case === "int64Value" || c.case === "uint64Value") {
        k.value.constantKind = { case: "doubleValue", value: Number(c.value) };
      }
    } else if (k.case === "callExpr") {
      const call = k.value;
      if (call.function === "size") {
        if (call.target) call.args.unshift(call.target);
        call.target = undefined;
        call.function = SIZE;
      } else if (call.function === "matches" && !call.target && call.args.length === 2) {
        call.target = call.args.shift();
      }
    }
  });
}

type Compiled = {
  condition: Condition;
  run: (bindings: Record<string, CelInput>) => unknown;
  hasRefs: readonly string[];
};

type Cached = { ok: true; compiled: Compiled } | { ok: false; error: ConditionError };
const caches = { condition: new Map<string, Cached>(), rule: new Map<string, Cached>() };
/** Per mode. Sources come from any caller, so the oldest entry makes room for a new one. */
const CACHE_LIMIT = 5_000;

function toError(e: unknown): ConditionError {
  const raw = e instanceof Error ? e.message : String(e);
  const m = /^<input>:(\d+):(\d+):\s*(.*)$/s.exec(raw);
  if (m) return { line: Number(m[1]), column: Number(m[2]), message: m[3] ?? raw };
  return { line: 0, column: 0, message: raw };
}

function compile(source: string, mode: "condition" | "rule" = "condition"): Cached {
  const cache = caches[mode];
  const hit = cache.get(source);
  if (hit) return hit;
  const env = envs[mode];
  let result: Cached;
  try {
    const ast = parse(source).expr;
    const references: string[] = [];
    walkExpr(ast, (n) => {
      if (n.exprKind.case === "identExpr" && !references.includes(n.exprKind.value.name)) {
        references.push(n.exprKind.value.name);
      }
    });
    // CEL's has() only accepts field selections, so `has(q_x)` is rewritten to a
    // boolean variable the evaluator binds per call. Parse again so the exposed AST stays pristine.
    const evalAst = parse(source);
    const hasRefs: string[] = [];
    walkExpr(evalAst.expr, (n) => {
      const k = n.exprKind;
      if (
        k.case !== "callExpr" ||
        k.value.function !== "has" ||
        k.value.target ||
        k.value.args.length !== 1
      )
        return;
      const arg = k.value.args[0];
      if (arg?.exprKind.case !== "identExpr") return;
      const name = arg.exprKind.value.name;
      if (!hasRefs.includes(name)) hasRefs.push(name);
      n.exprKind = {
        case: "identExpr",
        value: create(Expr_IdentSchema, { name: HAS_PREFIX + name }),
      };
    });
    if (mode === "rule") normalizeRule(evalAst.expr);
    const planned = plan(env, evalAst);
    result = {
      ok: true,
      compiled: {
        condition: { source, ast, references },
        run: (bindings) => planned(bindings),
        hasRefs,
      },
    };
  } catch (e) {
    result = { ok: false, error: toError(e) };
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(source, result);
  return result;
}

/** Parses a CEL Condition once (cached) or returns the syntax error with its position. */
export function compileCondition(source: string): CompileResult {
  const r = compile(source);
  return r.ok ? { ok: true, condition: r.compiled.condition } : r;
}

/**
 * Parses a Validation rule once (cached): the Condition grammar plus `+ - * /`, `size()`, `matches()`,
 * `max()` and `min()`. A `matches()` pattern that is not valid RE2 is reported as a syntax error.
 */
export function compileRule(source: string): CompileResult {
  const r = compile(source, "rule");
  if (!r.ok) return r;
  let bad: ConditionError | undefined;
  walkExpr(r.compiled.condition.ast, (n) => {
    const k = n.exprKind;
    if (bad || k.case !== "callExpr" || k.value.function !== "matches") return;
    const pattern = (k.value.target ? k.value.args[0] : k.value.args[1])?.exprKind;
    if (pattern?.case !== "constExpr" || pattern.value.constantKind.case !== "stringValue") return;
    const literal = JSON.stringify(pattern.value.constantKind.value);
    const out = compile(`"".matches(${literal})`, "rule");
    const probe = out.ok ? out.compiled.run({}) : undefined;
    if (isCelError(probe)) bad = { line: 0, column: 0, message: probe.message };
  });
  return bad ? { ok: false, error: bad } : { ok: true, condition: r.compiled.condition };
}

/**
 * True when `answers` satisfy the rule. A rule that reads an unset question, or cannot be
 * evaluated, passes: only a rule that evaluates to `false` fails. Never throws.
 */
export function evaluateRule(source: string, answers: Answers): boolean {
  const r = compile(source, "rule");
  if (!r.ok) return true;
  try {
    return r.compiled.run(bindingsFor(r.compiled, answers)) !== false;
  } catch {
    return true;
  }
}

/** Question IDs (identifiers) a Condition reads. Empty when it does not parse. */
export function conditionReferences(source: string): readonly string[] {
  const r = compile(source);
  return r.ok ? r.compiled.condition.references : [];
}

/** Unset means: absent, null, empty string, empty list or empty map. */
export function isAnswered(v: Answers[string]): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v !== "";
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}

function bindingsFor({ condition, hasRefs }: Compiled, answers: Answers): Record<string, CelInput> {
  // No prototype: CEL resolves an identifier by plain property read.
  const bindings = Object.create(null) as Record<string, CelInput>;
  const own = (name: string) => (Object.hasOwn(answers, name) ? answers[name] : undefined);
  for (const name of condition.references) {
    const v = own(name);
    // Maps (matrix answers) are only visible to has(); reading them is an error, so the Condition is false.
    if (isAnswered(v) && (typeof v !== "object" || Array.isArray(v))) {
      bindings[name] = v as CelInput;
    }
  }
  for (const name of hasRefs) bindings[HAS_PREFIX + name] = isAnswered(own(name));
  return bindings;
}

/**
 * Evaluates a Condition with the spec semantics: an unset question is a CEL error that
 * `&&`/`||` absorb when the other side decides; a final error (or non-boolean) is `false`.
 * Never throws.
 */
export function evaluateCondition(source: string, answers: Answers): boolean {
  const r = compile(source);
  if (!r.ok) return false;
  try {
    const out = r.compiled.run(bindingsFor(r.compiled, answers));
    return !isCelError(out) && out === true;
  } catch {
    return false;
  }
}
