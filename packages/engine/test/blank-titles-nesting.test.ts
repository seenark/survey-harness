import { describe, expect, test } from "bun:test";
import { applyOperation, parseForm, type Form, type Operation } from "../src/index";

const choice = {
  id: "q_pick",
  type: "single_choice",
  title: "Pick",
  options: [{ value: "a", label: "A" }],
};
const doc = (title: string, items: unknown[]) => ({
  schemaVersion: 1,
  title,
  sections: [{ id: "s_main", title: "Main", items }],
});
const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const form = load(doc("Survey", [choice]));
const add = (item: object) => ({ type: "add_item", parentId: "s_main", item }) as Operation;
const patch = (id: string, fields: object) =>
  ({ type: "update_item", id, patch: fields }) as Operation;

describe("blank titles and labels", () => {
  const refused: [string, Operation, string][] = [
    ["Form title", { type: "set_form", title: "  " }, "Form"],
    ["welcome title", { type: "set_form", welcome: { title: " " } }, "welcome"],
    ["Section title", patch("s_main", { title: " " }), "s_main"],
    ["question title", add({ id: "q_new", type: "text", title: "   " }), "q_new"],
    ["Group title", add({ id: "g_new", type: "group", title: " ", items: [] }), "g_new"],
    ["option label", patch("q_pick", { options: [{ value: "a", label: " " }] }), "q_pick"],
    [
      "matrix column label",
      add({
        id: "q_m",
        type: "matrix",
        title: "M",
        rows: [{ value: "r", label: "R" }],
        columns: [{ value: "c", label: " " }],
      }),
      "q_m",
    ],
    ["consent label", add({ id: "q_ok", type: "consent", title: "Ok", label: " " }), "q_ok"],
    [
      "__proto__ option value",
      patch("q_pick", { options: [{ value: "__proto__", label: "P" }] }),
      "__proto__",
    ],
    [
      "__proto__ rename",
      { type: "rename_id", questionId: "q_pick", from: "a", to: "__proto__" },
      "__proto__",
    ],
  ];
  test.each(refused)("refuses a %s and names the target", (_, op, target) => {
    const r = applyOperation(form, op);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain(target);
  });

  test("a stored Form with a blank title still opens and takes unrelated edits", () => {
    const stored = load(doc("  ", [{ ...choice, title: " " }]));
    expect(applyOperation(stored, patch("q_pick", { required: true })).ok).toBe(true);
    expect(applyOperation(stored, add({ id: "q_new", type: "text", title: "New" })).ok).toBe(true);
  });
});

/** A question with `levels - 1` questions nested under it. */
const chain = (levels: number) => {
  let item: object = { id: "q_1", type: "text", title: "t" };
  for (let i = 2; i <= levels; i++) {
    item = { id: `q_${i}`, type: "text", title: "t", children: [item] };
  }
  return item;
};

describe("nesting depth", () => {
  test("parseForm accepts 50 levels and refuses 51 and 5,000 with a parse error", () => {
    expect(parseForm(doc("Deep", [chain(50)])).ok).toBe(true);
    expect(parseForm(doc("Deep", [chain(51)])).ok).toBe(false);
    expect(parseForm(doc("Deep", [chain(5000)])).ok).toBe(false);
  });

  test("add_item refuses an item that would leave the Draft too deep to read", () => {
    const deep = load(doc("Deep", [chain(50)]));
    const child = { id: "q_leaf", type: "text", title: "leaf" };
    const under = { type: "add_item", parentId: "q_1", item: child } as Operation;
    expect(applyOperation(deep, under).ok).toBe(false);
    expect(applyOperation(form, add(chain(5000))).ok).toBe(false);
  });
});
