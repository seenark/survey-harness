import { describe, expect, test } from "bun:test";
import {
  applyOperation,
  applyOperations,
  conditionReferences,
  parseForm,
  publishedIdsOf,
  walkQuestions,
  Operation,
  type Form,
  type OperationContext,
  type Question,
} from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const load = (json: unknown): Form => {
  const r = parseForm(json);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};
const car = load(carServiceForm);

const ok = (form: Form, op: Operation, ctx?: OperationContext) => {
  const r = applyOperation(form, op, ctx);
  if (!r.ok) throw new Error(`${r.error.message} | ${r.error.suggested_fix}`);
  expect(parseForm(r.form).ok).toBe(true);
  return r;
};
const refused = (form: Form, op: Operation, ctx?: OperationContext) => {
  const before = structuredClone(form);
  const r = applyOperation(form, op, ctx);
  expect(r.ok).toBe(false);
  expect(form).toEqual(before);
  if (r.ok) throw new Error("expected refusal");
  expect(r.error.suggested_fix.length).toBeGreaterThan(0);
  return r.error;
};
const find = (form: Form, id: string): Question => {
  let hit: Question | undefined;
  walkQuestions(form, (q) => {
    if (q.id === id) hit = q;
  });
  if (!hit) throw new Error(`no ${id}`);
  return hit;
};
const ids = (form: Form) => {
  const out: string[] = [];
  walkQuestions(form, (q) => out.push(q.id));
  return out;
};

describe("update_item", () => {
  test("patches fields, keeps id and children, and null removes a field", () => {
    const r = ok(car, {
      type: "update_item",
      id: "q_complaint",
      patch: { title: "Details", required_if: null },
    });
    const q = find(r.form, "q_complaint");
    expect(q.title).toBe("Details");
    expect(q.required_if).toBeUndefined();
    expect(q.show_if).toBe("q_rating <= 2");
    expect(q.children?.map((c) => c.id)).toEqual(["q_problems"]);
  });

  test("type change is allowed when the result parses, with leftovers nulled", () => {
    const r = ok(car, {
      type: "update_item",
      id: "q_problems",
      patch: { type: "ranking", minSelections: null },
    });
    expect(find(r.form, "q_problems").type).toBe("ranking");
    expect(find(r.form, "q_photos")).toBeDefined();
  });

  test("type change is refused when the result does not parse", () => {
    const e = refused(car, {
      type: "update_item",
      id: "q_complaint",
      patch: { type: "single_choice" },
    });
    expect(e.message).toContain("options");
    expect(e.suggested_fix).toContain("null");
  });

  test("refuses id/children patches, unknown questions and invalid values", () => {
    expect(
      refused(car, { type: "update_item", id: "q_fuel", patch: { id: "q_new" } }).suggested_fix,
    ).toContain("rename_id");
    refused(car, { type: "update_item", id: "q_fuel", patch: { children: [] } });
    expect(
      refused(car, { type: "update_item", id: "q_nope", patch: { title: "x" } }).message,
    ).toContain("q_nope");
    refused(car, { type: "update_item", id: "q_photos", patch: { maxFiles: 99 } });
    refused(car, { type: "update_item", id: "q_photos", patch: { maxFiles: null } });
    refused(car, {
      type: "update_item",
      id: "q_problems",
      patch: { minSelections: 3, maxSelections: 1 },
    });
  });
});

describe("move_item", () => {
  test("moves between sections, into a question and within the same parent", () => {
    const toSection = ok(car, {
      type: "move_item",
      id: "q_comment",
      newParentId: "s_vehicle",
      index: 0,
    });
    expect(toSection.form.sections[0]!.items[0]!.id).toBe("q_comment");
    expect(toSection.form.sections[1]!.items.map((q) => q.id)).toEqual(["q_rating"]);

    const intoQuestion = ok(car, { type: "move_item", id: "q_comment", newParentId: "q_fuel" });
    expect(find(intoQuestion.form, "q_fuel").children?.map((c) => c.id)).toEqual(["q_comment"]);

    const within = ok(car, {
      type: "move_item",
      id: "q_fuel",
      newParentId: "s_vehicle",
      index: 2,
    });
    expect(within.form.sections[0]!.items.map((q) => q.id)).toEqual([
      "q_service",
      "q_non_ev_tip",
      "q_fuel",
    ]);
  });

  test("a parent left without children loses the empty children array", () => {
    const r = ok(car, { type: "move_item", id: "q_photos", newParentId: "s_vehicle" });
    expect(find(r.form, "q_problems").children).toBeUndefined();
  });

  test("refuses unknown ids, cycles and out of range index", () => {
    refused(car, { type: "move_item", id: "q_nope", newParentId: "s_vehicle" });
    expect(
      refused(car, { type: "move_item", id: "q_nope2", newParentId: "s_vehicle" }).message,
    ).toContain("q_nope2");
    refused(car, { type: "move_item", id: "q_fuel", newParentId: "s_nope" });
    expect(
      refused(car, { type: "move_item", id: "q_rating", newParentId: "q_photos" }).message,
    ).toContain("itself");
    refused(car, { type: "move_item", id: "q_rating", newParentId: "q_rating" });
    refused(car, { type: "move_item", id: "q_comment", newParentId: "s_vehicle", index: 9 });
  });
});

describe("delete_item", () => {
  test("deletes an unreferenced question", () => {
    const r = ok(car, { type: "delete_item", id: "q_non_ev_tip" });
    expect(ids(r.form)).not.toContain("q_non_ev_tip");
    expect(r.ok && r.notes).toBeUndefined();
  });

  test("deleting a subtree is fine when only its own members read each other", () => {
    const r = ok(car, { type: "delete_item", id: "q_complaint" });
    expect(ids(r.form)).not.toContain("q_photos");
    expect(find(r.form, "q_rating").children).toBeUndefined();
  });

  test("refuses while other Conditions read the question, listing them", () => {
    const e = refused(car, { type: "delete_item", id: "q_fuel" });
    expect(e.message).toContain("q_non_ev_tip.show_if");
    expect(e.message).toContain("q_service.options[oil_change].show_if");
    expect(e.suggested_fix).toContain("force");
  });

  test("refuses when a descendant is read from outside", () => {
    const e = refused(car, { type: "delete_item", id: "q_rating" });
    expect(e.message).toContain("q_comment.show_if");
  });

  test("force clears the reading Conditions and reports them", () => {
    const r = ok(car, { type: "delete_item", id: "q_fuel", force: true });
    expect(ids(r.form)).not.toContain("q_fuel");
    expect(find(r.form, "q_non_ev_tip").show_if).toBeUndefined();
    const service = find(r.form, "q_service");
    expect("options" in service && service.options.every((o) => o.show_if === undefined)).toBe(
      true,
    );
    expect(r.ok && r.notes?.length).toBe(3);
  });

  test("refuses an unknown question", () => {
    refused(car, { type: "delete_item", id: "q_nope" });
  });
});

describe("rename_id", () => {
  test("rewrites every Condition that reads it and nothing else", () => {
    const r = ok(car, { type: "rename_id", from: "q_fuel", to: "q_power" });
    expect(find(r.form, "q_power").id).toBe("q_power");
    expect(find(r.form, "q_non_ev_tip").show_if).toBe("!(q_power == 'ev')");
    const service = find(r.form, "q_service");
    expect("options" in service && service.options.map((o) => o.show_if)).toEqual([
      "q_power == 'petrol'",
      "q_power == 'ev'",
      undefined,
    ]);
    walkQuestions(r.form, (q) => {
      for (const c of [q.show_if, q.required_if]) {
        if (c) expect(conditionReferences(c)).not.toContain("q_fuel");
      }
    });
  });

  test("keeps string literals and has() / longer ids intact", () => {
    const f = load({
      schemaVersion: 1,
      title: "T",
      sections: [
        {
          id: "s_a",
          title: "A",
          items: [
            { id: "q_a", type: "text", title: "a" },
            { id: "q_a2", type: "text", title: "a2" },
            {
              id: "q_b",
              type: "text",
              title: "b",
              show_if: "q_a == 'q_a' && has(q_a) && q_a2 != \"q_a\" || q_a == r'q_a\\' ",
            },
          ],
        },
      ],
    });
    const r = ok(f, { type: "rename_id", from: "q_a", to: "q_z" });
    expect(find(r.form, "q_b").show_if).toBe(
      "q_z == 'q_a' && has(q_z) && q_a2 != \"q_a\" || q_z == r'q_a\\' ",
    );
  });

  test("refuses unknown, malformed, taken and unchanged ids", () => {
    refused(car, { type: "rename_id", from: "q_nope", to: "q_x" });
    refused(car, { type: "rename_id", from: "q_fuel", to: "Fuel" });
    expect(refused(car, { type: "rename_id", from: "q_fuel", to: "q_rating" }).message).toContain(
      "already",
    );
    refused(car, { type: "rename_id", from: "q_fuel", to: "q_fuel" });
  });

  test("refuses after publish, allows ids that were never published", () => {
    const ctx = { publishedIds: publishedIdsOf([car]) };
    const e = refused(car, { type: "rename_id", from: "q_fuel", to: "q_power" }, ctx);
    expect(e.message).toContain("published");
    const draft = ok(car, {
      type: "add_item",
      parentId: "s_vehicle",
      item: { id: "q_new", type: "text", title: "n" },
    }).form;
    ok(draft, { type: "rename_id", from: "q_new", to: "q_newer" }, ctx);
    refused(draft, { type: "rename_id", from: "q_fuel", to: "q_power" }, ctx);
  });
});

describe("rename_id", () => {
  const f = load({
    schemaVersion: 1,
    title: "T",
    sections: [
      {
        id: "s_a",
        title: "A",
        items: [
          {
            id: "q_pick",
            type: "multi_choice",
            title: "p",
            options: [
              { value: "red", label: "Red" },
              { value: "blue", label: "Blue" },
            ],
          },
          {
            id: "q_one",
            type: "single_choice",
            title: "o",
            options: [
              { value: "red", label: "Red" },
              { value: "blue", label: "Blue" },
            ],
          },
          {
            id: "q_t",
            type: "text",
            title: "t",
            show_if:
              "'red' in q_pick || q_one == 'red' || q_one in ['blue', 'red'] || 'red' != q_one || q_other_text == 'red'",
          },
          { id: "q_other_text", type: "text", title: "x" },
        ],
      },
    ],
  });

  test("rewrites only literals compared against that question", () => {
    const r = ok(f, {
      type: "rename_id",
      questionId: "q_pick",
      from: "red",
      to: "crimson",
    });
    const pick = find(r.form, "q_pick");
    expect("options" in pick && pick.options.map((o) => o.value)).toEqual(["crimson", "blue"]);
    const one = find(r.form, "q_one");
    expect("options" in one && one.options.map((o) => o.value)).toEqual(["red", "blue"]);
    expect(find(r.form, "q_t").show_if).toBe(
      "'crimson' in q_pick || q_one == 'red' || q_one in ['blue', 'red'] || 'red' != q_one || q_other_text == 'red'",
    );
  });

  test("handles ==, !=, in-list and either operand order", () => {
    const r = ok(f, {
      type: "rename_id",
      questionId: "q_one",
      from: "red",
      to: "crimson",
    });
    expect(find(r.form, "q_t").show_if).toBe(
      "'red' in q_pick || q_one == 'crimson' || q_one in ['blue', 'crimson'] || 'crimson' != q_one || q_other_text == 'red'",
    );
  });

  test("rewrites inside option show_if of other questions too", () => {
    const g = ok(car, {
      type: "rename_id",
      questionId: "q_fuel",
      from: "ev",
      to: "electric",
    });
    const service = find(g.form, "q_service");
    expect("options" in service && service.options[1]!.show_if).toBe("q_fuel == 'electric'");
    expect(find(g.form, "q_non_ev_tip").show_if).toBe("!(q_fuel == 'electric')");
  });

  test("refusals: unknown question/option, no options, malformed, taken, published", () => {
    refused(f, { type: "rename_id", questionId: "q_nope", from: "red", to: "x" });
    refused(f, { type: "rename_id", questionId: "q_pick", from: "green", to: "x" });
    refused(f, { type: "rename_id", questionId: "q_t", from: "red", to: "x" });
    refused(f, { type: "rename_id", questionId: "q_pick", from: "red", to: "Not Valid" });
    refused(f, { type: "rename_id", questionId: "q_pick", from: "red", to: "blue" });
    refused(f, { type: "rename_id", questionId: "q_pick", from: "red", to: "red" });
    const ctx = { publishedIds: publishedIdsOf([f]) };
    expect(
      refused(f, { type: "rename_id", questionId: "q_pick", from: "red", to: "crimson" }, ctx)
        .message,
    ).toContain("published");
    // another question's published option does not block this one
    const v2 = ok(f, {
      type: "add_item",
      parentId: "s_a",
      item: {
        id: "q_new",
        type: "dropdown",
        title: "n",
        options: [{ value: "red", label: "R" }],
      },
    }).form;
    ok(v2, { type: "rename_id", questionId: "q_new", from: "red", to: "crimson" }, ctx);
  });
});

describe("publishedIdsOf", () => {
  test("unions questions and options across versions", () => {
    const v2 = ok(car, {
      type: "add_item",
      parentId: "s_vehicle",
      item: {
        id: "q_new",
        type: "dropdown",
        title: "n",
        options: [{ value: "x", label: "X" }],
      },
    }).form;
    const p = publishedIdsOf([car, v2]);
    expect(p.questions).toContain("q_new");
    expect(p.questions).toContain("q_fuel");
    expect(p.options.q_fuel).toEqual(["ev", "petrol"]);
    expect(p.options.q_new).toEqual(["x"]);
    expect(publishedIdsOf([])).toEqual({ questions: [], options: {} });
  });
});

describe("set_condition", () => {
  test("sets, replaces and clears show_if / required_if", () => {
    const set = ok(car, {
      type: "set_condition",
      id: "q_comment",
      field: "show_if",
      condition: "q_rating >= 3",
    });
    expect(find(set.form, "q_comment").show_if).toBe("q_rating >= 3");
    const req = ok(car, {
      type: "set_condition",
      id: "q_comment",
      field: "required_if",
      condition: "q_rating == 1",
    });
    expect(find(req.form, "q_comment").required_if).toBe("q_rating == 1");
    const cleared = ok(car, {
      type: "set_condition",
      id: "q_comment",
      field: "show_if",
      condition: null,
    });
    expect(find(cleared.form, "q_comment").show_if).toBeUndefined();
  });

  test("targets an option's show_if", () => {
    const r = ok(car, {
      type: "set_condition",
      id: "q_service",
      optionValue: "tyre_rotation",
      field: "show_if",
      condition: "has(q_fuel)",
    });
    const service = find(r.form, "q_service");
    expect("options" in service && service.options[2]!.show_if).toBe("has(q_fuel)");
    const cleared = ok(car, {
      type: "set_condition",
      id: "q_service",
      optionValue: "oil_change",
      field: "show_if",
      condition: null,
    });
    const s2 = find(cleared.form, "q_service");
    expect("options" in s2 && s2.options[0]!.show_if).toBeUndefined();
  });

  test("refusals: syntax error, unknown references, bad targets", () => {
    expect(
      refused(car, {
        type: "set_condition",
        id: "q_comment",
        field: "show_if",
        condition: "q_rating <=",
      }).message,
    ).toContain("does not parse");
    expect(
      refused(car, {
        type: "set_condition",
        id: "q_comment",
        field: "show_if",
        condition: "q_ghost == 1",
      }).message,
    ).toContain("q_ghost");
    refused(car, {
      type: "set_condition",
      id: "q_nope",
      field: "show_if",
      condition: "has(q_fuel)",
    });
    refused(car, {
      type: "set_condition",
      id: "q_service",
      optionValue: "oil_change",
      field: "required_if",
      condition: "has(q_fuel)",
    });
    refused(car, {
      type: "set_condition",
      id: "q_service",
      optionValue: "ghost",
      field: "show_if",
      condition: "has(q_fuel)",
    });
    refused(car, {
      type: "set_condition",
      id: "q_comment",
      optionValue: "x",
      field: "show_if",
      condition: "has(q_fuel)",
    });
  });
});

describe("set_form", () => {
  test("sets the title, language and layout; null removes", () => {
    let f = ok(car, { type: "set_form", title: "New", language: "en", layout: "paged" }).form;
    expect([f.title, f.language, f.layout]).toEqual(["New", "en", "paged"]);
    f = ok(f, { type: "set_form", language: null }).form;
    expect(f.layout).toBe("paged");
    expect("language" in f).toBe(false);
  });

  test("theme merges over the existing theme, starting from defaults", () => {
    const first = ok(car, { type: "set_form", theme: { brandColor: "#ff0000" } });
    expect(first.form.theme).toEqual({
      brandColor: "#ff0000",
      textColor: "#1c1c1e",
      roundness: "medium",
      background: "#ffffff",
    });
    const second = ok(first.form, { type: "set_form", theme: { roundness: "none" } });
    expect(second.form.theme?.brandColor).toBe("#ff0000");
    expect(second.form.theme?.roundness).toBe("none");
    expect(ok(second.form, { type: "set_form", theme: null }).form.theme).toBeUndefined();
  });

  test("logo, cover, welcome and ending set and clear", () => {
    let f = ok(car, { type: "set_form", logo: { image: "img_logo", size: "large" } }).form;
    expect(f.logo).toEqual({ image: "img_logo", size: "large" });
    f = ok(f, { type: "set_form", logo: null }).form;
    expect(f.logo).toBeUndefined();

    f = ok(f, { type: "set_form", cover: { image: "img_cover", alt: "Shop" } }).form;
    expect(f.cover?.alt).toBe("Shop");

    f = ok(f, { type: "set_form", welcome: { title: "Hi", buttonLabel: "Go" } }).form;
    expect(f.welcome).toEqual({ title: "Hi", buttonLabel: "Go" });
    f = ok(f, { type: "set_form", welcome: null }).form;
    expect("welcome" in f).toBe(false);

    f = ok(f, { type: "set_form", ending: { title: "Bye", body: "Thanks" } }).form;
    expect(f.ending).toEqual({ title: "Bye", body: "Thanks" });
    f = ok(f, { type: "set_form", ending: null }).form;
    expect("ending" in f).toBe(false);
  });

  test("the Operation schema rejects malformed set_form and removed operations", () => {
    const parse = (op: unknown) => Operation.safeParse(op).success;
    expect(parse({ type: "set_form", theme: { brandColor: "red" } })).toBe(false);
    expect(parse({ type: "set_form", title: "" })).toBe(false);
    expect(parse({ type: "set_title", title: "x" })).toBe(false);
    expect(parse({ type: "delete_item", id: "q_a", force: true })).toBe(true);
  });
});

describe("set_validations", () => {
  test("stores rules on a question and null removes them", () => {
    const rules = [{ rule: "value > 0", message: "Positive please" }];
    const set = ok(car, { type: "set_validations", questionId: "q_comment", validations: rules });
    expect(find(set.form, "q_comment").validations).toEqual(rules);
    const cleared = ok(set.form, {
      type: "set_validations",
      questionId: "q_comment",
      validations: null,
    });
    expect(find(cleared.form, "q_comment").validations).toBeUndefined();
    refused(car, { type: "set_validations", questionId: "q_nope", validations: rules });
  });
});

describe("items and sections", () => {
  const text = (id: string) => ({ id, type: "text" as const, title: id });

  test("groups, text blocks, images and rows can be added, moved and deleted", () => {
    let f = ok(car, {
      type: "add_item",
      parentId: "s_vehicle",
      item: { type: "group", id: "g_extra", title: "Extra", items: [] },
    }).form;
    f = ok(f, { type: "add_item", parentId: "g_extra", item: text("q_in_group") }).form;
    f = ok(f, {
      type: "add_item",
      parentId: "g_extra",
      item: { type: "row", id: "r_pair", columns: [[], []] },
    }).form;
    f = ok(f, { type: "add_item", parentId: "r_pair", column: 1, item: text("q_cell") }).form;
    expect(ids(f)).toContain("q_cell");
    f = ok(f, { type: "move_item", id: "q_cell", newParentId: "r_pair", column: 0 }).form;
    const row = f.sections[0]!.items.find((i) => i.id === "g_extra");
    expect(JSON.stringify(row)).toContain('"columns":[[{"id":"q_cell"');
    f = ok(f, { type: "delete_item", id: "g_extra" }).form;
    expect(ids(f)).not.toContain("q_in_group");
  });

  test("a row cell is never a group or a row, and a question only holds questions", () => {
    const withRow = ok(car, {
      type: "add_item",
      parentId: "s_vehicle",
      item: { type: "row", id: "r_a", columns: [[], []] },
    }).form;
    refused(withRow, {
      type: "add_item",
      parentId: "r_a",
      column: 0,
      item: { type: "group", id: "g_x", title: "x", items: [] },
    });
    refused(car, {
      type: "add_item",
      parentId: "q_fuel",
      item: { type: "text_block", id: "t_x", body: "x" },
    });
    refused(withRow, { type: "add_item", parentId: "r_a", item: text("q_no_column") });
  });

  test("groups nest at most 5 deep", () => {
    let f = car;
    let parent = "s_vehicle";
    for (let n = 1; n <= 5; n++) {
      f = ok(f, {
        type: "add_item",
        parentId: parent,
        item: { type: "group", id: `g_${n}`, title: "g", items: [] },
      }).form;
      parent = `g_${n}`;
    }
    refused(f, {
      type: "add_item",
      parentId: "g_5",
      item: { type: "group", id: "g_6", title: "g", items: [] },
    });
  });

  test("sections are added, reordered, updated, renamed and deleted like items", () => {
    let f = ok(car, {
      type: "add_item",
      item: { id: "s_extra", title: "Extra", items: [text("q_extra")] },
      index: 0,
    }).form;
    expect(f.sections.map((s) => s.id)).toEqual(["s_extra", "s_vehicle", "s_feedback"]);
    f = ok(f, { type: "move_item", id: "s_extra" }).form;
    expect(f.sections.at(-1)!.id).toBe("s_extra");
    f = ok(f, { type: "update_item", id: "s_extra", patch: { title: "More" } }).form;
    expect(f.sections.at(-1)!.title).toBe("More");
    f = ok(f, {
      type: "set_condition",
      id: "s_extra",
      field: "show_if",
      condition: "has(q_fuel)",
    }).form;
    f = ok(f, { type: "rename_id", from: "q_fuel", to: "q_engine" }).form;
    expect(f.sections.at(-1)!.show_if).toBe("has(q_engine)");
    f = ok(f, { type: "rename_id", from: "s_extra", to: "s_more" }).form;
    expect(f.sections.at(-1)!.id).toBe("s_more");
    refused(f, {
      type: "add_item",
      parentId: "s_vehicle",
      item: { id: "s_in", title: "x", items: [] },
    });
    f = ok(f, { type: "delete_item", id: "s_more" }).form;
    expect(f.sections).toHaveLength(2);
  });

  test("deleting a question read by a section Condition needs force", () => {
    const gated = ok(car, {
      type: "set_condition",
      id: "s_feedback",
      field: "show_if",
      condition: "has(q_fuel)",
    }).form;
    refused(gated, { type: "delete_item", id: "q_fuel" });
    const forced = ok(gated, { type: "delete_item", id: "q_fuel", force: true });
    expect(forced.form.sections[1]!.show_if).toBeUndefined();
  });

  test("a group cannot change type into a question", () => {
    const f = ok(car, {
      type: "add_item",
      parentId: "s_vehicle",
      item: { type: "group", id: "g_a", title: "A", items: [] },
    }).form;
    refused(f, { type: "update_item", id: "g_a", patch: { type: "text" } });
  });
});

describe("applyOperations", () => {
  const add = (id: string) =>
    ({
      type: "add_item",
      parentId: "s_vehicle",
      item: { id, type: "text", title: id },
    }) as const;

  test("applies every operation in order and returns one Form", () => {
    const r = applyOperations(car, [
      add("q_one"),
      { type: "set_condition", id: "q_one", field: "show_if", condition: "has(q_fuel)" },
      { type: "rename_id", from: "q_one", to: "q_first" },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(find(r.form, "q_first").show_if).toBe("has(q_fuel)");
  });

  test("is atomic: the failing index is reported and nothing is applied", () => {
    const before = structuredClone(car);
    const r = applyOperations(car, [add("q_one"), add("q_two"), add("q_fuel"), add("q_three")]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.index).toBe(2);
    expect(r.error.message).toContain("q_fuel");
    expect(car).toEqual(before);
  });

  test("honours published ids across the batch", () => {
    const ctx = { publishedIds: publishedIdsOf([car]) };
    const r = applyOperations(
      car,
      [add("q_one"), { type: "rename_id", from: "q_fuel", to: "q_x" }],
      ctx,
    );
    expect(!r.ok && r.index).toBe(1);
  });
});
