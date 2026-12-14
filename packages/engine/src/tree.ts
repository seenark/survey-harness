import { isQuestion, type Form, type Item, type Question, type Section } from "./schema";

/** The lists of items an item directly contains, with the path segment that reaches each (`children`, `items`, `columns[0]`). */
export function childSlots(item: Item): { path: string; items: Item[] }[] {
  switch (item.type) {
    case "group":
      return [{ path: "items", items: item.items }];
    case "row":
      return item.columns.map((items, c) => ({ path: `columns[${c}]`, items }));
    case "text_block":
    case "image":
      return [];
    default:
      return item.children ? [{ path: "children", items: item.children }] : [];
  }
}

export type ItemContext = {
  section: Section;
  /** The item directly containing this one (a question for child questions, a group, a row). */
  parent: Item | undefined;
  /** Number of items above this one. 0 for items directly in a Section. */
  depth: number;
};

/** Visits every item of one Section in document order: parents before children, row cells in column order. */
export function walkSectionItems(
  section: Section,
  visit: (item: Item, ctx: ItemContext) => void,
): void {
  const go = (items: readonly Item[], parent: Item | undefined, depth: number) => {
    for (const item of items) {
      visit(item, { section, parent, depth });
      for (const slot of childSlots(item)) go(slot.items, item, depth + 1);
    }
  };
  go(section.items, undefined, 0);
}

/** Visits every item of the Form in document order. */
export function walkItems(form: Form, visit: (item: Item, ctx: ItemContext) => void): void {
  for (const s of form.sections) walkSectionItems(s, visit);
}

/** Visits every question in document order (parents before their children). `parent` is the parent question, if any. */
export function walkQuestions(
  form: Form,
  visit: (question: Question, parent: Question | undefined) => void,
): void {
  walkItems(form, (item, { parent }) => {
    if (isQuestion(item)) visit(item, parent && isQuestion(parent) ? parent : undefined);
  });
}
