import { celEnv, isCelError, parse, plan, type CelInput } from "@bufbuild/cel";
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

const env = celEnv();
const HAS_PREFIX = "__has_";

type Compiled = {
  condition: Condition;
  run: (bindings: Record<string, CelInput>) => unknown;
  hasRefs: readonly string[];
};

const cache = new Map<
  string,
  { ok: true; compiled: Compiled } | { ok: false; error: ConditionError }
>();

function toError(e: unknown): ConditionError {
  const raw = e instanceof Error ? e.message : String(e);
  const m = /^<input>:(\d+):(\d+):\s*(.*)$/s.exec(raw);
  if (m) return { line: Number(m[1]), column: Number(m[2]), message: m[3] ?? raw };
  return { line: 0, column: 0, message: raw };
}

function compile(source: string) {
  const hit = cache.get(source);
  if (hit) return hit;
  let result: { ok: true; compiled: Compiled } | { ok: false; error: ConditionError };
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
  cache.set(source, result);
  return result;
}

/** Parses a CEL Condition once (cached) or returns the syntax error with its position. */
export function compileCondition(source: string): CompileResult {
  const r = compile(source);
  return r.ok ? { ok: true, condition: r.compiled.condition } : r;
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

/**
 * Evaluates a Condition with the spec semantics: an unset question is a CEL error that
 * `&&`/`||` absorb when the other side decides; a final error (or non-boolean) is `false`.
 * Never throws.
 */
export function evaluateCondition(source: string, answers: Answers): boolean {
  const r = compile(source);
  if (!r.ok) return false;
  try {
    const { condition, hasRefs, run } = r.compiled;
    const bindings: Record<string, CelInput> = {};
    for (const name of condition.references) {
      const v = answers[name];
      // Maps (matrix answers) are only visible to has(); reading them is an error, so the Condition is false.
      if (isAnswered(v) && (typeof v !== "object" || Array.isArray(v))) {
        bindings[name] = v as CelInput;
      }
    }
    for (const name of hasRefs) bindings[HAS_PREFIX + name] = isAnswered(answers[name]);
    const out = run(bindings);
    return !isCelError(out) && out === true;
  } catch {
    return false;
  }
}
