import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { compileCondition } from "./conditions";
import type { Form, Question } from "./schema";
import { walkQuestions } from "./tree";
import { optionsOf } from "./validate/model";

export type ConditionOp = "==" | "!=" | "<" | "<=" | ">" | ">=";
type Value = string | number | boolean;
type Subject = { questionId: string; questionTitle: string };

export type ConditionNode =
  | (Subject & { kind: "compare"; op: ConditionOp; value: Value; valueLabel?: string })
  | (Subject & { kind: "in"; values: { value: Value; label?: string }[] })
  | (Subject & { kind: "contains"; value: Value; valueLabel?: string })
  | (Subject & { kind: "answered" })
  | { kind: "and" | "or"; children: ConditionNode[] }
  | { kind: "not"; child: ConditionNode };

export type ConditionDescription =
  | { ok: true; node: ConditionNode }
  | { ok: false; source: string };

const OPS: Record<string, ConditionOp> = {
  "_==_": "==",
  "_!=_": "!=",
  "_<_": "<",
  "_<=_": "<=",
  "_>_": ">",
  "_>=_": ">=",
};
const FLIP: Record<ConditionOp, ConditionOp> = {
  "==": "==",
  "!=": "!=",
  "<": ">",
  "<=": ">=",
  ">": "<",
  ">=": "<=",
};

const constOf = (e: Expr): Value | undefined => {
  if (e.exprKind.case !== "constExpr") return undefined;
  const c = e.exprKind.value.constantKind;
  switch (c.case) {
    case "stringValue":
    case "boolValue":
    case "doubleValue":
      return c.value;
    case "int64Value":
    case "uint64Value":
      return Number(c.value);
    default:
      return undefined;
  }
};

/**
 * Turns a Condition into a small tree a UI can phrase in any language, resolving question
 * titles and option labels from `form`. Anything outside the supported subset yields `ok: false`.
 */
export function describeCondition(form: Form, source: string): ConditionDescription {
  const compiled = compileCondition(source);
  if (!compiled.ok) return { ok: false, source };

  const questions = new Map<string, Question>();
  walkQuestions(form, (q) => {
    if (!questions.has(q.id)) questions.set(q.id, q);
  });

  const subject = (e: Expr): (Subject & { q: Question }) | undefined => {
    if (e.exprKind.case !== "identExpr") return undefined;
    const q = questions.get(e.exprKind.value.name);
    return q && { q, questionId: q.id, questionTitle: q.title };
  };
  const labelOf = (q: Question, value: Value): string | undefined =>
    (optionsOf(q)?.find((o) => o.value === value) as { label?: string } | undefined)?.label;

  const walk = (e: Expr): ConditionNode | undefined => {
    if (e.exprKind.case !== "callExpr" || e.exprKind.value.target) return undefined;
    const { function: fn, args } = e.exprKind.value;
    switch (fn) {
      case "_&&_":
      case "_||_": {
        const kind = fn === "_&&_" ? "and" : "or";
        const children: ConditionNode[] = [];
        for (const a of args) {
          const n = walk(a);
          if (!n) return undefined;
          // a && b && c parses as (a && b) && c; present it as one list
          if (n.kind === kind) children.push(...n.children);
          else children.push(n);
        }
        return { kind, children };
      }
      case "!_": {
        const child = args[0] && walk(args[0]);
        return child ? { kind: "not", child } : undefined;
      }
      case "has": {
        const s = args[0] && subject(args[0]);
        return s
          ? { kind: "answered", questionId: s.questionId, questionTitle: s.questionTitle }
          : undefined;
      }
      case "@in": {
        const [lhs, rhs] = args;
        if (!lhs || !rhs) return undefined;
        if (rhs.exprKind.case === "listExpr") {
          const s = subject(lhs);
          if (!s) return undefined;
          const values: { value: Value; label?: string }[] = [];
          for (const el of rhs.exprKind.value.elements) {
            const value = constOf(el);
            if (value === undefined) return undefined;
            const label = labelOf(s.q, value);
            values.push(label === undefined ? { value } : { value, label });
          }
          return { kind: "in", questionId: s.questionId, questionTitle: s.questionTitle, values };
        }
        const s = subject(rhs);
        const value = constOf(lhs);
        if (!s || value === undefined) return undefined;
        const label = labelOf(s.q, value);
        return {
          kind: "contains",
          questionId: s.questionId,
          questionTitle: s.questionTitle,
          value,
          ...(label !== undefined && { valueLabel: label }),
        };
      }
      default: {
        let op = OPS[fn];
        if (!op || args.length !== 2) return undefined;
        let s = subject(args[0]!);
        let value = constOf(args[1]!);
        if (!s) {
          s = subject(args[1]!);
          value = constOf(args[0]!);
          op = FLIP[op];
        }
        if (!s || value === undefined) return undefined;
        const label = labelOf(s.q, value);
        return {
          kind: "compare",
          questionId: s.questionId,
          questionTitle: s.questionTitle,
          op,
          value,
          ...(label !== undefined && { valueLabel: label }),
        };
      }
    }
  };

  const node = walk(compiled.condition.ast);
  return node ? { ok: true, node } : { ok: false, source };
}
