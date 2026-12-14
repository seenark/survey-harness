import { describe, expect, test } from "bun:test";
import { parseForm, validate, type Issue } from "../src/index";
import { branding } from "./fixtures/branding";

const text = (id: string, extra: object = {}) => ({ id, type: "text", title: id, ...extra });

function check(patch: object = {}, items: unknown[] = [text("q_a")], keepBranding = true): Issue[] {
  const r = parseForm({
    schemaVersion: 1,
    title: "T",
    ...(keepBranding ? branding : {}),
    sections: [{ id: "s_a", title: "A", items }],
    ...patch,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return validate(r.form);
}
const of = (issues: Issue[], code: string) => issues.filter((i) => i.code === code);

describe("validate: content emitters", () => {
  test("a clean branded form raises nothing", () => {
    expect(check()).toEqual([]);
  });

  test("Markdown problems are located by item and field", () => {
    const issues = check({}, [
      text("q_a", { title: "# big", description: "see [x](javascript:alert(1))" }),
      { id: "g_a", type: "group", title: "ok", body: "> quote", items: [text("q_b")] },
      { id: "t_a", type: "text_block", body: "<b>x</b>" },
    ]);
    expect(
      of(issues, "rich_text_unsupported").map((i) => [
        i.location.questionId ?? i.location.itemId,
        i.location.field,
      ]),
    ).toEqual([
      ["q_a", "title"],
      ["g_a", "body"],
      ["t_a", "body"],
    ]);
    const link = of(issues, "link_scheme_not_allowed");
    expect(link).toHaveLength(1);
    expect(link[0]!.location).toEqual({ questionId: "q_a", field: "description" });
    expect(check({}, [text("q_a", { title: "**bold** [ok](https://a.b)" })])).toEqual([]);
  });

  test("Form, welcome, ending, section and option text are checked", () => {
    const issues = check({
      title: "# T",
      welcome: { title: "ok", body: "# h" },
      ending: { title: "# e" },
      sections: [
        {
          id: "s_a",
          title: "# s",
          items: [
            {
              id: "q_c",
              type: "single_choice",
              title: "c",
              options: [{ value: "x", label: "# opt" }],
            },
          ],
        },
      ],
    });
    expect(
      of(issues, "rich_text_unsupported")
        .map((i) => i.location.field)
        .sort(),
    ).toEqual(["ending.title", "label", "title", "title", "welcome.body"]);
  });

  test("images: missing alt and unknown ids", () => {
    const issues = check({ cover: { image: "img_nope", alt: "" }, logo: { image: "img_gone" } }, [
      { id: "i_a", type: "image", image: "img_brand", alt: "" },
      { id: "i_b", type: "image", image: "img_other", alt: "x" },
      {
        id: "q_c",
        type: "single_choice",
        title: "c",
        options: [{ value: "x", label: "x", image: "img_nope2" }],
      },
    ]);
    expect(of(issues, "image_missing_alt").map((i) => i.location)).toEqual([
      { field: "cover.alt" },
      { itemId: "i_a", field: "alt" },
    ]);
    expect(of(issues, "unknown_image").map((i) => i.params.image)).toEqual([
      "img_gone",
      "img_nope",
      "img_other",
      "img_nope2",
    ]);
  });

  test("row column count, empty group", () => {
    const issues = check({}, [
      { id: "r_a", type: "row", columns: [[text("q_a")]] },
      { id: "r_b", type: "row", columns: [[text("q_b")], [text("q_c")]] },
      { id: "g_a", type: "group", title: "g", items: [] },
    ]);
    expect(of(issues, "row_column_count").map((i) => [i.location.itemId, i.params.count])).toEqual([
      ["r_a", 1],
    ]);
    expect(of(issues, "group_empty")).toMatchObject([
      { severity: "warning", location: { itemId: "g_a" } },
    ]);
  });

  test("no_cover and no_logo are suggestions", () => {
    const issues = check({}, [text("q_a")], false);
    expect(of(issues, "no_cover")[0]?.severity).toBe("suggestion");
    expect(of(issues, "no_logo")[0]?.severity).toBe("suggestion");
  });

  test("a section whose show_if can never hold", () => {
    const issues = check({
      sections: [
        { id: "s_a", title: "A", items: [text("q_a")] },
        { id: "s_b", title: "B", show_if: "q_a == 'x' && q_a == 'y'", items: [text("q_b")] },
        { id: "s_c", title: "C", show_if: "q_a == 'x'", items: [text("q_c")] },
      ],
    });
    expect(of(issues, "section_never_visible").map((i) => i.location.sectionId)).toEqual(["s_b"]);
  });

  test("long forms: scroll suggests paging, paged counts per page", () => {
    const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => text(`q_${p}${i}`));
    const scroll = check({}, many(31, "t"));
    expect(of(scroll, "long_form_not_paged")).toHaveLength(1);
    expect(of(scroll, "path_too_long")[0]?.params.count).toBe(31);
    expect(of(check({}, many(30, "t")), "long_form_not_paged")).toEqual([]);

    const sections = [
      { id: "s_a", title: "A", items: many(20, "a") },
      { id: "s_b", title: "B", items: many(20, "b") },
    ];
    expect(of(check({ sections, layout: "paged" }), "path_too_long")).toEqual([]);
    expect(of(check({ sections }), "long_form_not_paged")).toHaveLength(1);
    const heavy = [sections[0]!, { id: "s_b", title: "B", items: many(31, "b") }];
    const paged = of(check({ sections: heavy, layout: "paged" }), "path_too_long");
    expect(paged.map((i) => i.location.sectionId)).toEqual(["s_b"]);
  });
});

describe("validate: independent components", () => {
  test("only a component past the cap is reported capped, others stay exact", () => {
    const values = ["o1", "o2", "o3", "o4", "o5", "o6"].map((v) => ({ value: v, label: v }));
    const ids = ["q_a", "q_b", "q_c", "q_d", "q_e"];
    const items = [
      ...ids.map((id) => ({ id, type: "single_choice", title: id, options: values })),
      text("q_z", { show_if: ids.map((id) => `${id} == 'o1'`).join(" && ") }),
      text("q_x"),
      text("q_y", { show_if: "q_x == 'a' && q_x == 'b'" }),
    ];
    const issues = check({}, items);
    expect(of(issues, "exploration_capped")).toHaveLength(1);
    expect(of(issues, "question_never_visible").map((i) => i.location.questionId)).toEqual(["q_y"]);
  });
});

describe("validate: prefill_from_member", () => {
  test("email fits email questions and name fits text questions", () => {
    const items = [
      { id: "q_e", type: "email", title: "e", prefill_from_member: "email" },
      text("q_n", { prefill_from_member: "name" }),
    ];
    expect(of(check({}, items), "prefill_member_type_mismatch")).toEqual([]);
  });

  test("any other pairing is an error on that question", () => {
    const items = [
      text("q_a", { prefill_from_member: "email" }),
      { id: "q_e", type: "email", title: "e", prefill_from_member: "name" },
      { id: "q_l", type: "long_text", title: "l", prefill_from_member: "name" },
    ];
    const found = of(check({}, items), "prefill_member_type_mismatch");
    expect(found.map((i) => [i.location.questionId, i.severity])).toEqual([
      ["q_a", "error"],
      ["q_e", "error"],
      ["q_l", "error"],
    ]);
  });
});
