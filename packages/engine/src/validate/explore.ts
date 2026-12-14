import type { Expr } from "@bufbuild/cel-spec/cel/expr/syntax_pb.js";
import { compileCondition, evaluateCondition, walkExpr } from "../conditions";
import {
  answerKind,
  isQuestion,
  type Answers,
  type AnswerValue,
  type Form,
  type Item,
  type Question,
} from "../schema";
import { childSlots } from "../tree";
import { simulate, simulateWithHooks, type ConditionSite } from "../simulate";
import type { Issue, Params } from "./issue";
import { buildComponents, type Component } from "./components";
import { conditionSites, optionsOf, type Model, type QInfo } from "./model";

export const MAX_COMBINATIONS = 10_000;
export const MAX_PATH_LENGTH = 30;
const OTHER_STRING = "__other__";

type Candidate = { value: AnswerValue | undefined; gap: boolean };

type Literals = { nums: Set<number>; strs: Set<string> };

/** Constants compared with each question id, anywhere in the form's parseable Conditions. */
function collectLiterals(model: Model): Map<string, Literals> {
  const out = new Map<string, Literals>();
  const get = (id: string) => {
    let l = out.get(id);
    if (!l) out.set(id, (l = { nums: new Set(), strs: new Set() }));
    return l;
  };
  const addConst = (id: string, e: Expr) => {
    if (e.exprKind.case !== "constExpr") return;
    const c = e.exprKind.value.constantKind;
    if (c.case === "stringValue") get(id).strs.add(c.value);
    else if (c.case === "int64Value" || c.case === "uint64Value") get(id).nums.add(Number(c.value));
    else if (c.case === "doubleValue") get(id).nums.add(c.value);
  };
  for (const source of allSources(model)) {
    const r = compileCondition(source);
    if (!r.ok) continue;
    walkExpr(r.condition.ast, (n) => {
      if (n.exprKind.case !== "callExpr") return;
      const args = n.exprKind.value.args;
      for (const a of args) {
        if (a.exprKind.case !== "identExpr") continue;
        const id = a.exprKind.value.name;
        for (const other of args) {
          if (other === a) continue;
          if (other.exprKind.case === "listExpr") {
            for (const e of other.exprKind.value.elements) addConst(id, e);
          } else addConst(id, other);
        }
      }
    });
  }
  return out;
}

function allSources(model: Model): string[] {
  return [...model.list.flatMap((i) => conditionSites(i.q)), ...model.gates.map((g) => g.show_if)];
}

function candidates(info: QInfo, lits: Literals | undefined): Candidate[] {
  const q = info.q;
  const kind = answerKind(q);
  const opts = optionsOf(q)?.map((o) => o.value);
  const unset: Candidate = { value: undefined, gap: false };
  switch (kind) {
    case "bool":
      return [{ value: true, gap: true }, { value: false, gap: true }, unset];
    case "number": {
      const vals = new Set<number>();
      for (const n of lits?.nums ?? []) for (const d of [-1, 0, 1]) vals.add(n + d);
      if (vals.size === 0) vals.add(0);
      return [...[...vals].sort((a, b) => a - b).map((value) => ({ value, gap: true })), unset];
    }
    case "map":
      return [unset];
    case "list": {
      const items = opts ?? [...(lits?.strs ?? [])];
      return [...items.map((v) => ({ value: [v], gap: true })), unset];
    }
    case "string": {
      if (opts) return [...opts.map((value) => ({ value, gap: true })), unset];
      const strs = [...(lits?.strs ?? [])].map((value) => ({
        value,
        gap: true,
      }));
      return [...strs, { value: OTHER_STRING, gap: false }, unset];
    }
  }
}

const show = (v: AnswerValue | undefined) =>
  v === undefined ? "unset" : Array.isArray(v) ? `[${v.join(", ")}]` : String(v);

function describeAnswers(answers: Answers, ids: readonly string[]): string {
  const parts = ids.map((id) => `${id} = ${show(answers[id] as AnswerValue | undefined)}`);
  return parts.length > 0 ? parts.join(", ") : "any answers";
}

/** The explored answers as parallel id/value lists ("unset" for an unanswered question). */
function answerParams(answers: Answers, ids: readonly string[]): Params {
  return {
    answerIds: [...ids],
    answerValues: ids.map((id) => show(answers[id] as AnswerValue | undefined)),
  };
}

/** Enumerates the answer combinations of one component's varied questions (capped at MAX_COMBINATIONS). */
function forEachCombination(
  comp: Component,
  lits: Map<string, Literals>,
  visit: (answers: Answers) => void,
): { total: number; capped: boolean } {
  const { vary } = comp;
  const domains = vary.map((i) => candidates(i, lits.get(i.q.id)));

  let total = 1;
  for (const d of domains) total *= d.length;
  const count = Math.min(total, MAX_COMBINATIONS);

  for (let n = 0; n < count; n++) {
    const answers: Record<string, AnswerValue> = {};
    let rest = n;
    for (let k = vary.length - 1; k >= 0; k--) {
      const d = domains[k]!;
      const v = d[rest % d.length]!.value;
      rest = Math.floor(rest / d.length);
      if (v !== undefined) answers[vary[k]!.q.id] = v;
    }
    visit(answers);
  }
  return { total, capped: total > MAX_COMBINATIONS };
}

type Best = { n: number; answers: Answers };

export function exploreIssues(form: Form, model: Model, unreliable: ReadonlySet<string>): Issue[] {
  const issues: Issue[] = [];
  const lits = collectLiterals(model);

  const unreliableAll = new Set(unreliable);
  for (const i of model.list) {
    if (i.ancestors.some((a) => unreliable.has(a))) unreliableAll.add(i.q.id);
  }

  const showIfOf = new Map<string, string>();
  for (const i of model.list) if (i.q.show_if !== undefined) showIfOf.set(i.q.id, i.q.show_if);
  for (const g of model.gates) showIfOf.set(g.id, g.show_if);

  const visibleEver = new Set<string>();
  const emptyOptions = new Map<string, Answers>();
  const requiredHidden = new Map<string, Answers>();
  const never = new Set<string>();
  const sectionOf = (id: string) => model.byId.get(id)!.ancestors.at(-1)!;

  // Longest path: components are independent, so their longest paths add up.
  const { plain, comps } = buildComponents(form, model);
  const bestTotal: Best[] = [];
  const bestPage = new Map<string, Best[]>();
  const plainPage = new Map<string, number>();
  for (const i of plain) {
    const s = sectionOf(i.q.id);
    plainPage.set(s, (plainPage.get(s) ?? 0) + 1);
  }
  let capped: { comp: Component; total: number } | undefined;

  for (const comp of comps) {
    const requirable = comp.questions.filter(
      (i) => i.q.required === true || i.q.required_if !== undefined,
    );
    let top: Best = { n: -1, answers: {} };
    const pages = new Map<string, Best>();
    const { total, capped: isCapped } = forEachCombination(comp, lits, (answers) => {
      const sim = simulate(comp.form, answers);
      const visible = new Set(sim.visibleQuestions);
      for (const id of visible) visibleEver.add(id);
      for (const id of sim.visibleSections) visibleEver.add(id);
      if (visible.size > top.n) top = { n: visible.size, answers };
      const perPage = new Map<string, number>();
      for (const id of visible) {
        const s = sectionOf(id);
        perPage.set(s, (perPage.get(s) ?? 0) + 1);
      }
      for (const [s, n] of perPage) if (n > (pages.get(s)?.n ?? 0)) pages.set(s, { n, answers });
      for (const [id, opts] of Object.entries(sim.visibleOptions)) {
        if (opts.length === 0 && !emptyOptions.has(id)) emptyOptions.set(id, answers);
      }
      const effective: Record<string, AnswerValue> = {};
      for (const id of visible) if (id in answers) effective[id] = answers[id]!;
      for (const info of requirable) {
        const q = info.q;
        if (visible.has(q.id) || requiredHidden.has(q.id)) continue;
        if (
          q.required === true ||
          (q.required_if !== undefined && evaluateCondition(q.required_if, effective))
        ) {
          requiredHidden.set(q.id, answers);
        }
      }
    });
    bestTotal.push(top);
    for (const [s, b] of pages) bestPage.set(s, [...(bestPage.get(s) ?? []), b]);
    if (isCapped) {
      if (!capped || total > capped.total) capped = { comp, total };
    } else {
      // A capped component may have missed the states that show a member.
      for (const i of comp.questions) if (!visibleEver.has(i.q.id)) never.add(i.q.id);
      for (const s of comp.sections) if (!visibleEver.has(s)) never.add(s);
    }
  }

  const merge = (parts: Best[]): Answers => Object.assign({}, ...parts.map((p) => p.answers));
  const longest = plain.length + bestTotal.reduce((n, b) => n + b.n, 0);
  const pageCount = (s: string) =>
    (plainPage.get(s) ?? 0) + (bestPage.get(s) ?? []).reduce((n, b) => n + b.n, 0);

  for (const s of form.sections) {
    if (!never.has(s.id) || unreliable.has(s.id)) continue;
    issues.push({
      code: "section_never_visible",
      severity: "error",
      message: `Section ${s.id} can never be shown: no combination of answers satisfies its show_if \`${s.show_if}\`.`,
      params: { sectionId: s.id, source: s.show_if! },
      location: { sectionId: s.id, field: "show_if" },
      suggested_fix: {
        description: `Change the show_if of ${s.id} so some answers make it visible, or remove the section.`,
      },
    });
  }

  for (const i of model.list) {
    const q = i.q;
    if (!never.has(q.id) || unreliableAll.has(q.id)) continue;
    if (i.ancestors.some((a) => model.byId.has(a) && never.has(a))) continue;
    issues.push({
      code: "question_never_visible",
      severity: "error",
      message: `${q.id} can never be shown: no combination of answers satisfies its show_if${q.show_if ? ` \`${q.show_if}\`` : ""}.`,
      params: {
        questionId: q.id,
        ...(q.show_if !== undefined && { source: q.show_if }),
      },
      location: { questionId: q.id, field: "show_if" },
      suggested_fix: {
        description: `Change the show_if of ${q.id} so some answers make it visible, or remove the question.`,
      },
    });
  }

  for (const i of model.list) {
    const answers = emptyOptions.get(i.q.id);
    if (!answers) continue;
    const refs = new Set<string>();
    for (const o of optionsOf(i.q) ?? []) {
      const r = o.show_if === undefined ? undefined : compileCondition(o.show_if);
      if (r?.ok) for (const id of r.condition.references) refs.add(id);
    }
    issues.push({
      code: "no_visible_options",
      severity: "error",
      message: `${i.q.id} has no visible option when ${describeAnswers(answers, [...refs])}.`,
      params: { questionId: i.q.id, ...answerParams(answers, [...refs]) },
      location: { questionId: i.q.id, field: "options" },
      suggested_fix: {
        description: `Add an option to ${i.q.id} without a show_if (or one that covers this case), or loosen the option show_if Conditions.`,
      },
    });
  }

  for (const i of model.list) {
    const answers = requiredHidden.get(i.q.id);
    if (!answers || never.has(i.q.id) || unreliableAll.has(i.q.id)) continue;
    const q = i.q;
    const via = q.show_if ?? i.ancestors.map((a) => showIfOf.get(a)).find((c) => c !== undefined);
    issues.push({
      code: "required_but_hidden",
      severity: "warning",
      message: `${q.id} is ${q.required === true ? "required" : "required_if its Condition holds"} but can be hidden (e.g. when ${describeAnswers(answers, via ? conditionRefs(via) : [])}).`,
      params: {
        questionId: q.id,
        required: q.required === true,
        ...(via !== undefined && { source: via }),
        ...answerParams(answers, via ? conditionRefs(via) : []),
      },
      location: {
        questionId: q.id,
        field: q.required === true ? "required" : "required_if",
      },
      suggested_fix: {
        description: via
          ? `Replace required: true with required_if: \`${via}\` so it is only required while visible.`
          : `Make ${q.id} required only while it is visible: set required_if to the Condition that shows it.`,
      },
    });
  }

  // Condition gaps among siblings that depend on one and the same question.
  const lists: Question[][] = [];
  const collect = (items: readonly Item[]) => {
    lists.push(items.filter(isQuestion));
    for (const item of items) for (const slot of childSlots(item)) collect(slot.items);
  };
  for (const s of form.sections) collect(s.items);
  for (const siblings of lists) {
    const groups = new Map<string, Question[]>();
    for (const q of siblings) {
      if (q.show_if === undefined || unreliableAll.has(q.id)) continue;
      const r = compileCondition(q.show_if);
      if (!r.ok || r.condition.references.length !== 1) continue;
      const only = r.condition.references[0]!;
      if (!model.byId.has(only)) continue;
      groups.set(only, [...(groups.get(only) ?? []), q]);
    }
    for (const [id, group] of groups) {
      if (group.length < 2) continue;
      const info = model.byId.get(id)!;
      const values = candidates(info, lits.get(id)).filter((c) => c.gap && c.value !== undefined);
      const covered = values.map((c) =>
        group.some((q) => evaluateCondition(q.show_if!, { [id]: c.value! })),
      );
      if (!covered.some(Boolean)) continue;
      values.forEach((c, k) => {
        if (covered[k]) return;
        issues.push({
          code: "condition_gap",
          severity: "warning",
          message: `When ${id} = ${show(c.value)}, none of ${group.map((q) => q.id).join(", ")} is visible, although they are for other values of ${id}.`,
          params: {
            questionId: id,
            value: show(c.value),
            questionIds: group.map((q) => q.id),
            sources: group.map((q) => q.show_if!),
          },
          location: { questionId: group[0]!.id, field: "show_if" },
          suggested_fix: {
            description: `Cover ${id} = ${show(c.value)}: widen one of the Conditions (${group.map((q) => `\`${q.show_if}\``).join(", ")}) or add a branch for it.`,
          },
        });
      });
    }
  }

  const tooLong = (count: number, answers: Answers, location: Issue["location"]) => {
    const ids = Object.keys(answers);
    issues.push({
      code: "path_too_long",
      severity: "suggestion",
      message: `A respondent can be shown ${count} questions${location.sectionId ? ` on page ${location.sectionId}` : ""} (limit ${MAX_PATH_LENGTH}), e.g. when ${describeAnswers(answers, ids)}.`,
      params: {
        count,
        limit: MAX_PATH_LENGTH,
        ...(location.sectionId !== undefined && { sectionId: location.sectionId }),
        ...answerParams(answers, ids),
      },
      location,
      suggested_fix: {
        description: `Shorten the longest path: remove questions or hide some behind show_if Conditions so no respondent sees more than ${MAX_PATH_LENGTH}${location.sectionId ? " on one page" : ""}.`,
      },
    });
  };
  if (form.layout === "paged") {
    for (const s of form.sections) {
      const count = pageCount(s.id);
      if (count > MAX_PATH_LENGTH)
        tooLong(count, merge(bestPage.get(s.id) ?? []), { sectionId: s.id });
    }
  } else if (longest > MAX_PATH_LENGTH) {
    tooLong(longest, merge(bestTotal), {});
    issues.push({
      code: "long_form_not_paged",
      severity: "suggestion",
      message: `A respondent can be shown ${longest} questions on one page. Set layout to "paged" to show one Section at a time.`,
      params: { count: longest },
      location: { field: "layout" },
      suggested_fix: {
        description: "Show the Form one Section at a time.",
        operation: { type: "set_form", layout: "paged" },
      },
    });
  }

  if (capped) {
    const vary = capped.comp.vary;
    issues.push({
      code: "exploration_capped",
      severity: "suggestion",
      message: `Conditions reference ${vary.length} questions with ${capped.total} answer combinations that depend on each other; only the first ${MAX_COMBINATIONS} were explored, so some problems may not be reported.`,
      params: {
        questionCount: vary.length,
        combinations: capped.total,
        limit: MAX_COMBINATIONS,
      },
      location: {},
      suggested_fix: {
        description:
          "Simplify the Conditions so fewer questions drive visibility together, then validate again.",
      },
    });
  }
  return issues;
}

function conditionRefs(source: string): string[] {
  const r = compileCondition(source);
  return r.ok ? [...r.condition.references] : [];
}

/**
 * Which outcomes each Condition site takes over the explored states, counting only actual
 * evaluations (a `required_if` is only evaluated while its question is visible). When
 * exploration was capped the result is not exhaustive: callers should stay strict.
 */
export function reachableOutcomes(
  form: Form,
  model: Model,
  site: (s: ConditionSite) => string,
): { outcomes: Map<string, { t: boolean; f: boolean }>; capped: boolean } {
  const outcomes = new Map<string, { t: boolean; f: boolean }>();
  const lits = collectLiterals(model);
  let anyCapped = false;
  for (const comp of buildComponents(form, model).comps) {
    const { capped } = forEachCombination(comp, lits, (answers) => {
      simulateWithHooks(comp.form, answers, {
        onCondition(s, result) {
          const k = site(s);
          const o = outcomes.get(k) ?? { t: false, f: false };
          if (result) o.t = true;
          else o.f = true;
          outcomes.set(k, o);
        },
      });
    });
    anyCapped ||= capped;
  }
  return { outcomes, capped: anyCapped };
}
