import { compileCondition } from "../conditions";
import type { Form, Item, Question } from "../schema";
import { conditionSites, type Model, type QInfo } from "./model";

/**
 * Questions and containers whose visibility can only be decided together. Different components
 * share no Condition, so they are explored separately and their results add up.
 */
export type Component = {
  /** Questions some Condition of the Form reads, in document order. Only these are varied. */
  vary: QInfo[];
  questions: QInfo[];
  /** Ids of the Sections with a show_if in this component. */
  sections: string[];
  /** The Form cut down to the component's members and what contains them; simulate() gives the same answers for them. */
  form: Form;
};

export type Components = {
  /** Questions with no Condition anywhere around them: always visible. */
  plain: QInfo[];
  comps: Component[];
};

const referencesOf = (source: string, model: Model): string[] => {
  const r = compileCondition(source);
  return r.ok ? r.condition.references.filter((id) => model.byId.has(id)) : [];
};

/**
 * Nodes are questions and gates. A node is joined to the questions its own Conditions and
 * Validation rules read, and to every container above it that has a show_if.
 */
export function buildComponents(form: Form, model: Model): Components {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    for (let n = x; n !== r;) {
      const next = parent.get(n)!;
      parent.set(n, r);
      n = next;
    }
    return r;
  };
  const union = (a: string, b: string) => parent.set(find(a), find(b));

  const gated = new Set(model.gates.map((g) => g.id));
  for (const i of model.list) {
    parent.set(i.q.id, i.q.id);
    if (i.q.show_if !== undefined) gated.add(i.q.id);
  }
  for (const g of model.gates) parent.set(g.id, g.id);

  const link = (id: string, sources: string[], ancestors: string[]) => {
    for (const src of sources) for (const ref of referencesOf(src, model)) union(id, ref);
    for (const a of ancestors) if (gated.has(a)) union(id, a);
  };
  const referenced = new Set<string>();
  for (const i of model.list) {
    const sites = conditionSites(i.q);
    for (const src of sites) for (const ref of referencesOf(src, model)) referenced.add(ref);
    link(i.q.id, [...sites, ...(i.q.validations ?? []).map((v) => v.rule)], i.ancestors);
  }
  for (const g of model.gates) {
    for (const ref of referencesOf(g.show_if, model)) referenced.add(ref);
    link(g.id, [g.show_if], g.ancestors);
  }

  type Group = { questions: QInfo[]; sections: string[]; needed: Set<string> };
  const groups = new Map<string, Group>();
  const group = (id: string): Group => {
    const root = find(id);
    let g = groups.get(root);
    if (!g) {
      g = { questions: [], sections: [], needed: new Set() };
      groups.set(root, g);
    }
    return g;
  };
  for (const i of model.list) {
    const g = group(i.q.id);
    g.questions.push(i);
    g.needed.add(i.q.id);
    for (const a of i.ancestors) g.needed.add(a);
  }
  for (const g of model.gates) {
    const grp = group(g.id);
    if (g.kind === "section") grp.sections.push(g.id);
    grp.needed.add(g.id);
    for (const a of g.ancestors) grp.needed.add(a);
  }

  const plain: QInfo[] = [];
  const comps: Component[] = [];
  for (const g of groups.values()) {
    const only = g.questions[0];
    if (
      g.questions.length === 1 &&
      g.sections.length === 0 &&
      only &&
      conditionSites(only.q).length === 0
    ) {
      plain.push(only);
      continue;
    }
    comps.push({
      vary: g.questions.filter((i) => referenced.has(i.q.id)),
      questions: g.questions,
      sections: g.sections,
      form: prune(form, g.needed),
    });
  }
  plain.sort((a, b) => a.index - b.index);
  return { plain, comps };
}

function prune(form: Form, needed: Set<string>): Form {
  const keep = (items: Item[]): Item[] =>
    items
      .filter((i) => needed.has(i.id))
      .map((i): Item => {
        switch (i.type) {
          case "group":
            return { ...i, items: keep(i.items) };
          case "row":
            return { ...i, columns: i.columns.map((c) => keep(c) as never) };
          case "text_block":
          case "image":
            return i;
          default:
            return i.children ? ({ ...i, children: keep(i.children) } as Question) : i;
        }
      });
  return {
    ...form,
    sections: form.sections
      .filter((s) => needed.has(s.id))
      .map((s) => ({ ...s, items: keep(s.items) })),
  };
}
