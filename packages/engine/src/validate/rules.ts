import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { compileRule } from "../conditions";
import { answerKind } from "../schema";
import type { Issue, Params } from "./issue";
import { nearest, type Model } from "./model";

type Kind = "bool" | "string" | "number" | "list" | "map" | "null" | "unknown";
const UNKNOWN: Kind = "unknown";

const ALLOWED =
  "comparisons, &&, ||, !, `in`, has(), + - * /, size(), matches(), max(), min(), literals and question ids";

const ARITH: Record<string, string> = { "_+_": "+", "_-_": "-", "_*_": "*", "_/_": "/" };
const ORDER: Record<string, string> = { "_<_": "<", "_<=_": "<=", "_>_": ">", "_>=_": ">=" };

/**
 * Static checks of every Validation rule: syntax, unknown ids, references to later questions
 * (a rule may read its own question and earlier ones) and operand types.
 */
export function ruleIssues(model: Model): Issue[] {
  const issues: Issue[] = [];
  const ids = [...model.byId.keys()];

  for (const info of model.list) {
    (info.q.validations ?? []).forEach((v, index) => {
      const location: Issue["location"] = {
        questionId: info.q.id,
        field: `validations[${index}].rule`,
      };
      const seen = new Set<string>();
      const err = (
        code: Issue["code"],
        message: string,
        description: string,
        extra: Params = {},
      ) => {
        if (seen.has(`${code}|${message}`)) return;
        seen.add(`${code}|${message}`);
        issues.push({
          code,
          severity: "error",
          message: `${info.q.id}, validation rule ${index + 1} \`${v.rule}\`: ${message}`,
          params: { questionId: info.q.id, index, source: v.rule, ...extra },
          location,
          suggested_fix: { description },
        });
      };
      const syntax = (message: string, extra: Params = {}) =>
        err("validation_syntax", message, `Rewrite the rule using only ${ALLOWED}.`, {
          detail: message,
          ...extra,
        });
      const mismatch = (message: string, description: string) =>
        err("validation_type_mismatch", message, description);

      const compiled = compileRule(v.rule);
      if (!compiled.ok) {
        const { line, column, message } = compiled.error;
        const at = line > 0 ? ` (line ${line}, column ${column})` : "";
        syntax(`syntax error${at}: ${message.trim()}`, { line, column });
        return;
      }

      const ident = (name: string): Kind => {
        const target = model.byId.get(name);
        if (!target) {
          const near = nearest(name, ids);
          err(
            "condition_unknown_question",
            `"${name}" is not a question id${near ? `; did you mean "${near}"?` : ""}`,
            near
              ? `Replace "${name}" with "${near}" (or add a question with id "${name}").`
              : `Reference an existing question id, or add a question with id "${name}".`,
            { name, ...(near !== undefined && { nearest: near }) },
          );
          return UNKNOWN;
        }
        if (target.index > info.index) {
          err(
            "validation_forward_reference",
            `"${name}" comes later in the form than ${info.q.id}, so it is not answered yet when this rule runs`,
            `Move "${name}" before ${info.q.id}, or put the rule on the later question ("${name}").`,
            { name },
          );
        }
        return answerKind(target.q);
      };

      const need = (k: Kind, want: Kind[], what: string) => {
        if (k !== UNKNOWN && !want.includes(k)) {
          mismatch(
            `${what} needs ${want.join(" or ")} but got ${k}`,
            `Use ${what} only with ${want.join(" or ")} values.`,
          );
        }
      };

      const check = (expr: Expr): Kind => {
        const kind = expr.exprKind;
        switch (kind.case) {
          case "constExpr": {
            const c = kind.value.constantKind.case;
            if (c === "stringValue") return "string";
            if (c === "int64Value" || c === "uint64Value" || c === "doubleValue") return "number";
            if (c === "boolValue") return "bool";
            if (c === "nullValue") return "null";
            syntax("this kind of literal is not allowed");
            return UNKNOWN;
          }
          case "identExpr":
            return ident(kind.value.name);
          case "listExpr":
            kind.value.elements.forEach(check);
            return "list";
          case "callExpr": {
            const { function: fn, target } = kind.value;
            // `a.size()` and `size(a)` are the same call, as are `a.matches(p)` and `matches(a, p)`.
            const args = target ? [target, ...kind.value.args] : kind.value.args;
            if (target && fn !== "size" && fn !== "matches") {
              syntax(`method call .${fn}() is not allowed`);
              args.forEach(check);
              return UNKNOWN;
            }
            if (fn === "_&&_" || fn === "_||_" || fn === "!_") {
              for (const a of args) need(check(a), ["bool"], `\`${fn.replaceAll("_", "")}\``);
              return "bool";
            }
            if (fn === "_==_" || fn === "_!=_") {
              const [a, b] = args.map(check) as [Kind, Kind];
              const op = fn === "_==_" ? "==" : "!=";
              if (a === "list" || b === "list") {
                mismatch(
                  `a list cannot be compared with ${op}`,
                  "Use `'value' in q_id` to test list membership, or size(q_id) to compare its length.",
                );
              } else if (![a, b].includes("unknown") && ![a, b].includes("null") && a !== b) {
                mismatch(
                  `cannot compare ${a} ${op} ${b}`,
                  "Compare values of the same kind: numbers with numbers, text with text.",
                );
              }
              return "bool";
            }
            if (fn in ORDER) {
              const [a, b] = args.map(check) as [Kind, Kind];
              for (const k of [a, b]) need(k, ["number", "string"], `\`${ORDER[fn]}\``);
              if (
                a !== b &&
                a !== UNKNOWN &&
                b !== UNKNOWN &&
                (a === "number" || a === "string") &&
                (b === "number" || b === "string")
              ) {
                mismatch(
                  `cannot compare ${a} ${ORDER[fn]} ${b}`,
                  "Compare numbers with numbers and text with text.",
                );
              }
              return "bool";
            }
            if (fn in ARITH || fn === "-_") {
              for (const a of args) need(check(a), ["number"], `\`${ARITH[fn] ?? "-"}\``);
              return "number";
            }
            if (fn === "@in") {
              const [a, b] = args.map(check) as [Kind, Kind];
              need(b, ["list"], "`in` (right side)");
              need(a, ["number", "string", "bool"], "`in` (left side)");
              return "bool";
            }
            if (fn === "has") {
              if (args.length !== 1 || args[0]!.exprKind.case !== "identExpr") {
                syntax("has() only accepts a single question id");
                args.forEach(check);
              } else check(args[0]!);
              return "bool";
            }
            if (fn === "size") {
              if (args.length !== 1) syntax("size() takes one argument");
              for (const a of args) need(check(a), ["string", "list"], "size()");
              return "number";
            }
            if (fn === "matches") {
              if (args.length !== 2) syntax("matches() takes a text and a pattern");
              for (const a of args) need(check(a), ["string"], "matches()");
              return "bool";
            }
            if (fn === "max" || fn === "min") {
              if (args.length < 2 || args.length > 6) syntax(`${fn}() takes 2 to 6 numbers`);
              for (const a of args) need(check(a), ["number"], `${fn}()`);
              return "number";
            }
            syntax(`\`${fn.replace(/^_|_$/g, "")}\` is not allowed`, { name: fn });
            args.forEach(check);
            return UNKNOWN;
          }
          default:
            syntax(
              "this construct (field access, comprehension, map or message literal) is not allowed",
            );
            return UNKNOWN;
        }
      };

      const root = check(compiled.condition.ast);
      if (root !== UNKNOWN && root !== "bool") {
        mismatch(
          `the rule must evaluate to true/false but is ${root}`,
          "Turn it into a comparison, e.g. add `== q_total` or `> 0`.",
        );
      }
    });
  }
  return issues;
}
