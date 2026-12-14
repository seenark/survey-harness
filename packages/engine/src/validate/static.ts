import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { compileCondition } from "../conditions";
import { answerKind } from "../schema";
import type { Issue, Params } from "./issue";
import { nearest, optionsOf, type Model, type QInfo } from "./model";

type Kind = "bool" | "string" | "number" | "list" | "map" | "null" | "unknown";

/** What the checker knows about a sub-expression. */
type T = {
  k: Kind;
  /** The question when the expression is a bare question id. */
  q?: QInfo;
  /** The value when the expression is a string literal. */
  lit?: string;
  /** Element types when the expression is a list literal. */
  elems?: T[];
};

/** Who owns a Condition: a question, or a section/group/row/text block/image (a gate). */
type Owner = {
  id: string;
  /** Question: its position. Gate: number of questions before it. */
  index: number;
  isQuestion: boolean;
  /** Ids of the questions and containers around it. */
  ancestors: string[];
  location: Issue["location"];
};

type Site = {
  owner: Owner;
  source: string;
  field: "show_if" | "required_if";
  optionValue?: string;
};

const UNKNOWN: T = { k: "unknown" };
const ALLOWED =
  "comparisons (==, !=, <, <=, >, >=), &&, ||, !, `in`, has(), literals and question ids";

export type StaticResult = {
  issues: Issue[];
  /** Questions and gates whose own show_if is broken or part of a cycle: layer 2 cannot judge them. */
  unreliable: Set<string>;
};

export function staticIssues(model: Model): StaticResult {
  const issues: Issue[] = [];
  const unreliable = new Set<string>();
  const edges = new Map<string, Set<string>>();

  for (const gate of model.gates) {
    const owner: Owner = {
      id: gate.id,
      index: gate.index,
      isQuestion: false,
      ancestors: gate.ancestors,
      location: gate.kind === "section" ? { sectionId: gate.id } : { itemId: gate.id },
    };
    const found = checkSite(model, { owner, source: gate.show_if, field: "show_if" }, new Map());
    issues.push(...found);
    if (found.some((i) => i.severity === "error")) unreliable.add(gate.id);
  }

  for (const info of model.list) {
    const q = info.q;
    const owner: Owner = {
      id: q.id,
      index: info.index,
      isQuestion: true,
      ancestors: info.ancestors,
      location: { questionId: q.id },
    };
    const sites: Site[] = [];
    if (q.show_if !== undefined) sites.push({ owner, source: q.show_if, field: "show_if" });
    if (q.required_if !== undefined) {
      sites.push({ owner, source: q.required_if, field: "required_if" });
    }
    for (const o of optionsOf(q) ?? []) {
      if (o.show_if !== undefined) {
        sites.push({
          owner,
          source: o.show_if,
          field: "show_if",
          optionValue: o.value,
        });
      }
    }
    for (const site of sites) {
      const found = checkSite(model, site, edges);
      issues.push(...found);
      if (
        site.field === "show_if" &&
        site.optionValue === undefined &&
        found.some((i) => i.severity === "error")
      ) {
        unreliable.add(q.id);
      }
    }
  }

  for (const scc of cycles(model, edges)) {
    const ids = scc.map((i) => i.q.id);
    for (const id of ids) unreliable.add(id);
    const first = scc[0]!;
    issues.push({
      code: "condition_cycle",
      severity: "error",
      message: `Conditions form a cycle: ${[...ids, ids[0]!].join(" -> ")}. None of these questions can be decided.`,
      params: { questionIds: ids },
      location: { questionId: first.q.id },
      suggested_fix: {
        description: `Break the cycle by changing one of the Conditions of ${ids.join(", ")} so it only references questions that come earlier in the form.`,
      },
    });
  }
  return { issues, unreliable };
}

function checkSite(model: Model, site: Site, edges: Map<string, Set<string>>): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  const where = site.optionValue
    ? `option "${site.optionValue}" of ${site.owner.id}`
    : `${site.field} of ${site.owner.id}`;
  const location: Issue["location"] = {
    ...site.owner.location,
    field: site.field,
    ...(site.optionValue !== undefined && { optionValue: site.optionValue }),
  };
  const err = (code: Issue["code"], message: string, description: string, extra: Params) => {
    const key = `${code}|${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      code,
      severity: "error",
      message: `${where}, Condition \`${site.source}\`: ${message}`,
      params: {
        ...(site.owner.isQuestion ? { questionId: site.owner.id } : { itemId: site.owner.id }),
        field: site.field,
        source: site.source,
        ...(site.optionValue !== undefined && {
          optionValue: site.optionValue,
        }),
        ...extra,
      },
      location,
      suggested_fix: { description },
    });
  };

  const compiled = compileCondition(site.source);
  if (!compiled.ok) {
    const { line, column, message } = compiled.error;
    const at = line > 0 ? ` (line ${line}, column ${column})` : "";
    err(
      "condition_syntax",
      `syntax error${at}: ${message.trim()}`,
      `Rewrite the Condition so it parses${at}. Allowed: ${ALLOWED}.`,
      { line, column, detail: message.trim() },
    );
    return out;
  }

  const ids = [...model.byId.keys()];
  const edge = edges.get(site.owner.id) ?? new Set<string>();
  edges.set(site.owner.id, edge);

  const ident = (name: string): T => {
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
    edge.add(name);
    const { owner } = site;
    if (owner.isQuestion && target.index === owner.index) {
      err(
        "condition_self_reference",
        `"${name}" is the question this Condition belongs to`,
        `Remove the reference to "${name}"; a question cannot depend on its own answer.`,
        { name, relation: "self" },
      );
    } else if (target.ancestors.includes(owner.id)) {
      err(
        "condition_self_reference",
        owner.isQuestion
          ? `"${name}" is a descendant of ${owner.id}, which is only visible after ${owner.id} is answered`
          : `"${name}" is inside ${owner.id}, which is only visible once this Condition holds`,
        `Reference a question that comes before ${owner.id} instead of "${name}".`,
        { name, relation: "descendant" },
      );
    } else if (owner.isQuestion ? target.index > owner.index : target.index >= owner.index) {
      err(
        "condition_forward_reference",
        `"${name}" comes later in the form than ${owner.id}, so it is not answered yet when this Condition is evaluated`,
        `Move "${name}" before ${owner.id}, or reference a question that comes earlier.`,
        { name },
      );
    }
    return { k: answerKind(target.q), q: target };
  };

  const mismatch = (message: string, description: string, params: Params) =>
    err("condition_type_mismatch", message, description, params);

  const checkOption = (idSide: T, litSide: T) => {
    if (!idSide.q || litSide.lit === undefined) return;
    const opts = optionsOf(idSide.q.q);
    if (!opts) return;
    const values = opts.map((o) => o.value);
    if (values.includes(litSide.lit)) return;
    const near = nearest(litSide.lit, values);
    err(
      "condition_unknown_option",
      `"${litSide.lit}" is not an option of ${idSide.q.q.id} (options: ${values.join(", ")})${near ? `; did you mean "${near}"?` : ""}`,
      near
        ? `Replace '${litSide.lit}' with '${near}'.`
        : `Use one of the option values of ${idSide.q.q.id}: ${values.join(", ")}.`,
      {
        value: litSide.lit,
        targetQuestionId: idSide.q.q.id,
        options: values,
        ...(near !== undefined && { nearest: near }),
      },
    );
  };

  const describe = (t: T) => (t.q ? `${t.q.q.id} (${t.k})` : t.k);

  const tp = (side: "left" | "right", t: T): Params => ({
    [`${side}Type`]: t.k,
    ...(t.q && { [`${side}QuestionId`]: t.q.q.id }),
  });

  const expectBool = (t: T, what: string) => {
    if (t.k !== "unknown" && t.k !== "bool") {
      mismatch(
        `${what} needs a true/false value but got ${describe(t)}`,
        `Compare it first, e.g. ${t.q ? `${t.q.q.id} == '...'` : "a comparison"}, or use has(${t.q?.q.id ?? "q_id"}).`,
        {
          reason: "needs_bool",
          operator: what.replaceAll("`", ""),
          ...tp("left", t),
        },
      );
    }
  };

  const check = (expr: Expr): T => {
    const kind = expr.exprKind;
    switch (kind.case) {
      case "constExpr": {
        const c = kind.value.constantKind;
        switch (c.case) {
          case "stringValue":
            return { k: "string", lit: c.value };
          case "int64Value":
          case "uint64Value":
          case "doubleValue":
            return { k: "number" };
          case "boolValue":
            return { k: "bool" };
          case "nullValue":
            return { k: "null" };
          default:
            err(
              "condition_unsupported",
              `this kind of literal is not allowed`,
              `Use only string, number or true/false literals. Allowed: ${ALLOWED}.`,
              { construct: "literal" },
            );
            return UNKNOWN;
        }
      }
      case "identExpr":
        return ident(kind.value.name);
      case "listExpr":
        return { k: "list", elems: kind.value.elements.map(check) };
      case "callExpr": {
        const fn = kind.value.function;
        const args = kind.value.args;
        if (kind.value.target) {
          err(
            "condition_unsupported",
            `method call .${fn}() is not allowed`,
            `Remove the call. Allowed: ${ALLOWED}.`,
            { construct: "method", name: fn },
          );
          args.forEach(check);
          return UNKNOWN;
        }
        switch (fn) {
          case "_&&_":
          case "_||_":
            for (const a of args) expectBool(check(a), `\`${fn === "_&&_" ? "&&" : "||"}\``);
            return { k: "bool" };
          case "!_":
            for (const a of args) expectBool(check(a), "`!`");
            return { k: "bool" };
          case "_==_":
          case "_!=_": {
            const op = fn === "_==_" ? "==" : "!=";
            const [a, b] = [check(args[0]!), check(args[1]!)];
            if (a.k === "list" || b.k === "list") {
              const l = a.k === "list" ? a : b;
              const id = l.q?.q.id;
              mismatch(
                `a list cannot be compared with ${op}`,
                id
                  ? `Use \`'value' in ${id}\` to test whether ${id} contains a value, or has(${id}) to test that it is answered.`
                  : "Use `in` to test list membership.",
                {
                  reason: "list_compare",
                  op,
                  ...(id !== undefined && { listQuestionId: id }),
                },
              );
            } else if (
              a.k !== "unknown" &&
              b.k !== "unknown" &&
              a.k !== "null" &&
              b.k !== "null" &&
              a.k !== b.k
            ) {
              mismatch(
                `cannot compare ${describe(a)} ${op} ${describe(b)}`,
                `Compare values of the same kind: ${a.q ? `${a.q.q.id} is a ${a.k}` : `left side is a ${a.k}`}, ${b.q ? `${b.q.q.id} is a ${b.k}` : `right side is a ${b.k}`}.`,
                {
                  reason: "kind_mismatch",
                  op,
                  ...tp("left", a),
                  ...tp("right", b),
                },
              );
            } else {
              checkOption(a, b);
              checkOption(b, a);
            }
            return { k: "bool" };
          }
          case "_<_":
          case "_<=_":
          case "_>_":
          case "_>=_": {
            const op = fn.slice(1, -1);
            const [a, b] = [check(args[0]!), check(args[1]!)];
            for (const t of [a, b]) {
              if (t.k === "bool" || t.k === "list" || t.k === "map" || t.k === "null") {
                mismatch(
                  `${op} cannot order ${describe(t)}`,
                  `Use ${op} only between two numbers or two strings.`,
                  { reason: "not_orderable", op, ...tp("left", t) },
                );
              }
            }
            if (
              (a.k === "number" || a.k === "string") &&
              (b.k === "number" || b.k === "string") &&
              a.k !== b.k
            ) {
              mismatch(
                `cannot compare ${describe(a)} ${op} ${describe(b)}`,
                `Compare numbers with numbers (e.g. ${op === "<" ? "< 3" : `${op} 3`}) and strings with strings.`,
                {
                  reason: "kind_mismatch",
                  op,
                  ...tp("left", a),
                  ...tp("right", b),
                },
              );
            }
            return { k: "bool" };
          }
          case "@in": {
            const [a, b] = [check(args[0]!), check(args[1]!)];
            if (b.k !== "list" && b.k !== "unknown") {
              mismatch(
                `\`in\` needs a list on its right side but got ${describe(b)}`,
                b.q
                  ? `Use == instead (${b.q.q.id} == '...'), or put the values in a list: ${a.q?.q.id ?? "q_id"} in ['a', 'b'].`
                  : "Write the right side as a list, e.g. ['a', 'b'], or a multi-answer question id.",
                { reason: "in_not_list", ...tp("right", b) },
              );
            } else if (b.elems) {
              for (const e of b.elems) {
                if (a.k !== "unknown" && e.k !== "unknown" && a.k !== e.k) {
                  mismatch(
                    `cannot test ${describe(a)} against a ${e.k} in the list`,
                    `Use list entries of the same kind as ${describe(a)}.`,
                    { reason: "in_list_elem", ...tp("left", a), elemType: e.k },
                  );
                  break;
                }
              }
              for (const e of b.elems) checkOption(a, e);
            } else if (b.q) {
              checkOption(b, a);
            }
            if (a.k === "list") {
              mismatch(
                `\`in\` cannot test a list (${describe(a)}) for membership`,
                "Put a single value on the left side of `in`.",
                { reason: "in_list_lhs", ...tp("left", a) },
              );
            }
            return { k: "bool" };
          }
          case "has": {
            const arg = args[0];
            if (args.length !== 1 || !arg || arg.exprKind.case !== "identExpr") {
              err(
                "condition_unsupported",
                "has() only accepts a single question id",
                "Write has(q_some_id).",
                { construct: "has_args" },
              );
              args.forEach(check);
            } else {
              check(arg);
            }
            return { k: "bool" };
          }
          default: {
            const name = fn.replace(/^_|_$/g, "");
            err(
              "condition_unsupported",
              `\`${name}\` is not allowed (no function calls, macros, arithmetic or ternaries)`,
              `Rewrite using only ${ALLOWED}.`,
              { construct: "function", name },
            );
            args.forEach(check);
            return UNKNOWN;
          }
        }
      }
      case "selectExpr":
        err(
          "condition_unsupported",
          "field access is not allowed",
          `Reference the question id directly. Allowed: ${ALLOWED}.`,
          { construct: "field_access" },
        );
        if (kind.value.operand) check(kind.value.operand);
        return UNKNOWN;
      default:
        err(
          "condition_unsupported",
          "this construct (comprehension, map or message literal) is not allowed",
          `Rewrite using only ${ALLOWED}.`,
          { construct: "other" },
        );
        return UNKNOWN;
    }
  };

  const root = check(compiled.condition.ast);
  if (root.k !== "unknown" && root.k !== "bool") {
    mismatch(
      `the Condition must evaluate to true/false but is ${describe(root)}`,
      "Turn it into a comparison or has() test.",
      { reason: "root_not_bool", ...tp("left", root) },
    );
  }
  return out;
}

/** Strongly connected components of size >= 2, each in document order, ordered by first member. */
function cycles(model: Model, edges: Map<string, Set<string>>): QInfo[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: QInfo[][] = [];

  const connect = (id: string) => {
    index.set(id, counter);
    low.set(id, counter);
    counter++;
    stack.push(id);
    onStack.add(id);
    for (const w of edges.get(id) ?? []) {
      if (!model.byId.has(w)) continue;
      if (!index.has(w)) {
        connect(w);
        low.set(id, Math.min(low.get(id)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(id, Math.min(low.get(id)!, index.get(w)!));
      }
    }
    if (low.get(id) === index.get(id)) {
      const comp: QInfo[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(model.byId.get(w)!);
      } while (w !== id);
      if (comp.length > 1) result.push(comp.sort((a, b) => a.index - b.index));
    }
  };

  for (const info of model.list) if (!index.has(info.q.id)) connect(info.q.id);
  return result.sort((a, b) => a[0]!.index - b[0]!.index);
}
