import { parse } from "@bufbuild/cel";
import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { walkExpr } from "./conditions";
import type { TestCase } from "./run-tests";
import type { Answers, AnswerValue } from "./schema";

/** One `rename_id`: a section or item id, or with `questionId` an option value of that question. */
export type Rename = { from: string; to: string; questionId?: string };

/** `record` with the key `from` moved to `to`. A leftover `to` entry of a deleted question gives way. */
function renameKey<V>(record: Record<string, V>, from: string, to: string): Record<string, V> {
  if (!Object.hasOwn(record, from)) return record;
  return Object.fromEntries(
    Object.entries(record).flatMap(([k, v]) => (k === to ? [] : [[k === from ? to : k, v]])),
  );
}

/** Stored answers as they read after `rename`. */
export function renameAnswers(answers: Answers, rename: Rename): Answers {
  const { from, to, questionId } = rename;
  if (questionId === undefined) return renameKey(answers, from, to);
  if (!Object.hasOwn(answers, questionId)) return answers;
  const value = answers[questionId];
  const renamed = (
    Array.isArray(value)
      ? value.map((v: string) => (v === from ? to : v))
      : value === from
        ? to
        : value
  ) as AnswerValue | null | undefined;
  return { ...answers, [questionId]: renamed };
}

/** A Test case's expectations as they read after `rename`. */
export function renameExpectations(expect: TestCase["expect"], rename: Rename): TestCase["expect"] {
  const { from, to, questionId } = rename;
  const swap = (xs: string[]) => xs.map((x) => (x === from ? to : x));
  const { visible, hidden, required, invalid, options } = expect;
  if (questionId !== undefined) {
    if (!options || !Object.hasOwn(options, questionId)) return expect;
    return { ...expect, options: { ...options, [questionId]: swap(options[questionId]!) } };
  }
  return {
    ...expect,
    ...(visible && { visible: swap(visible) }),
    ...(hidden && { hidden: swap(hidden) }),
    ...(required && { required: swap(required) }),
    ...(invalid && { invalid: swap(invalid) }),
    ...(options && { options: renameKey(options, from, to) }),
  };
}

type Edit = { start: number; end: number; text: string };

function applyEdits(source: string, edits: Edit[]): string {
  let out = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return out;
}

function parseWithOffsets(source: string) {
  try {
    const parsed = parse(source);
    const offsetOf = (e: Expr): number | undefined => {
      const p = parsed.sourceInfo?.positions[Number(e.id)];
      return p === undefined ? undefined : Number(p);
    };
    return { expr: parsed.expr, offsetOf };
  } catch {
    return undefined;
  }
}

/**
 * Renames every read of identifier `from` (a question id) in a Condition or Validation rule. Works on the
 * parsed expression, so string literals that happen to contain `from` are left untouched.
 * Returns the source unchanged when it does not parse or does not read `from`.
 */
export function renameIdentifier(source: string, from: string, to: string): string {
  const p = parseWithOffsets(source);
  if (!p?.expr) return source;
  const edits: Edit[] = [];
  walkExpr(p.expr, (n) => {
    if (n.exprKind.case !== "identExpr" || n.exprKind.value.name !== from) return;
    const at = p.offsetOf(n);
    if (at !== undefined && source.startsWith(from, at)) {
      edits.push({ start: at, end: at + from.length, text: to });
    }
  });
  return applyEdits(source, edits);
}

/** End offset (exclusive) of the string literal starting at `at`, plus the offset where its content starts. */
function literalBounds(
  source: string,
  at: number,
): { inner: number; innerEnd: number; end: number } | undefined {
  let i = at;
  let raw = false;
  while (source[i] === "r" || source[i] === "R" || source[i] === "b" || source[i] === "B") {
    if (source[i] === "r" || source[i] === "R") raw = true;
    i++;
  }
  const quote = source[i];
  if (quote !== "'" && quote !== '"') return undefined;
  const triple = source.startsWith(quote.repeat(3), i);
  const delim = triple ? quote.repeat(3) : quote;
  const inner = i + delim.length;
  let j = inner;
  while (j < source.length) {
    if (!raw && source[j] === "\\") {
      j += 2;
      continue;
    }
    if (source.startsWith(delim, j)) return { inner, innerEnd: j, end: j + delim.length };
    j++;
  }
  return undefined;
}

function stringConst(e: Expr | undefined): string | undefined {
  if (e?.exprKind.case !== "constExpr") return undefined;
  const k = e.exprKind.value.constantKind;
  return k.case === "stringValue" ? k.value : undefined;
}

function isIdent(e: Expr | undefined, name: string): boolean {
  return e?.exprKind.case === "identExpr" && e.exprKind.value.name === name;
}

/**
 * Renames the option value `from` to `to` wherever a Condition or Validation rule compares question
 * `questionId` against it: `q == 'from'`, `'from' != q`, `'from' in q`, `q in ['from', ...]`.
 * Other string literals are left untouched.
 */
export function renameOptionLiteral(
  source: string,
  questionId: string,
  from: string,
  to: string,
): string {
  const p = parseWithOffsets(source);
  if (!p?.expr) return source;
  const edits: Edit[] = [];
  const retarget = (literal: Expr | undefined) => {
    if (!literal || stringConst(literal) !== from) return;
    const at = p.offsetOf(literal);
    const b = at === undefined ? undefined : literalBounds(source, at);
    if (b) edits.push({ start: b.inner, end: b.innerEnd, text: to });
  };
  walkExpr(p.expr, (n) => {
    if (n.exprKind.case !== "callExpr") return;
    const { function: fn, args } = n.exprKind.value;
    if (args.length !== 2) return;
    const [a, b] = args;
    if (fn === "_==_" || fn === "_!=_") {
      if (isIdent(a, questionId)) retarget(b);
      else if (isIdent(b, questionId)) retarget(a);
    } else if (fn === "@in") {
      if (isIdent(b, questionId)) retarget(a);
      else if (isIdent(a, questionId) && b?.exprKind.case === "listExpr") {
        for (const el of b.exprKind.value.elements) retarget(el);
      }
    }
  });
  return applyEdits(source, edits);
}
