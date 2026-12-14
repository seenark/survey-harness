import { branding } from "./fixtures/branding";
import { describe, expect, test } from "bun:test";
import { ISSUE_CODES, parseForm, validate, type Form, type Issue } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const text = (id: string, extra: object = {}) => ({
  id,
  type: "text",
  title: id,
  ...extra,
});
const num = (id: string, extra: object = {}) => ({
  id,
  type: "number",
  title: id,
  ...extra,
});
const choice = (id: string, values: string[], extra: object = {}) => ({
  id,
  type: "single_choice",
  title: id,
  options: values.map((value) => ({ value, label: value })),
  ...extra,
});

function form(...items: unknown[]): Form {
  const r = parseForm({
    schemaVersion: 1,
    ...branding,
    title: "T",
    sections: [{ id: "s_a", title: "A", items }],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
}

const codes = (issues: Issue[]) => issues.map((i) => i.code);
const find = (issues: Issue[], code: string) => issues.find((i) => i.code === code);

describe("validate: clean forms", () => {
  test("the car service fixture has no errors", () => {
    const r = parseForm(carServiceForm);
    if (!r.ok) throw new Error("fixture invalid");
    expect(validate(r.form).filter((i) => i.severity === "error")).toEqual([]);
  });

  test("a form without Conditions has no issues", () => {
    expect(validate(form(text("q_a"), num("q_b")))).toEqual([]);
  });

  test("every issue has a non-empty suggested fix", () => {
    const issues = validate(
      form(text("q_a", { show_if: "q_x ==" }), text("q_b", { show_if: "q_zz == 1" })),
    );
    expect(issues.length).toBeGreaterThan(0);
    for (const i of issues) expect(i.suggested_fix.description.length).toBeGreaterThan(0);
  });
});

describe("validate layer 1", () => {
  test("reports syntax errors with a position", () => {
    const i = find(
      validate(form(num("q_a"), text("q_b", { show_if: "q_a ==" }))),
      "condition_syntax",
    );
    expect(i?.severity).toBe("error");
    expect(i?.message).toMatch(/line \d+, column \d+/);
    expect(i?.location).toEqual({ questionId: "q_b", field: "show_if" });
  });

  test("unknown identifier suggests the nearest question id", () => {
    const f = carServiceForm as {
      sections: { items: { children?: { show_if?: string }[] }[] }[];
    };
    const broken = structuredClone(f);
    broken.sections[1]!.items[0]!.children![0]!.show_if = "q_ratng <= 2";
    const r = parseForm(broken);
    if (!r.ok) throw new Error("invalid");
    const i = find(validate(r.form), "condition_unknown_question");
    expect(i?.severity).toBe("error");
    expect(i?.suggested_fix.description).toContain("q_rating");
  });

  test("forward and self references", () => {
    const fwd = validate(form(text("q_a", { show_if: "q_b == 'x'" }), text("q_b")));
    expect(codes(fwd)).toContain("condition_forward_reference");
    const self = validate(
      form(
        text("q_a", { show_if: "q_a == 'x'" }),
        text("q_b", { children: [text("q_c")], show_if: "has(q_a)" }),
      ),
    );
    expect(codes(self)).toContain("condition_self_reference");
    const desc = validate(form(text("q_a", { show_if: "q_c == 'x'", children: [text("q_c")] })));
    expect(find(desc, "condition_self_reference")?.message).toContain("descendant");
    expect(codes(validate(form(text("q_a"), text("q_b", { show_if: "q_a == 'x'" }))))).toEqual([]);
  });

  test("Condition cycles", () => {
    const issues = validate(
      form(text("q_a", { show_if: "q_b == 'x'" }), text("q_b", { show_if: "q_a == 'x'" })),
    );
    const c = find(issues, "condition_cycle");
    expect(c?.message).toContain("q_a -> q_b -> q_a");
    expect(c?.severity).toBe("error");
  });

  test("constructs outside the allowed subset", () => {
    for (const src of [
      "size(q_a) > 1",
      "q_n + 1 > 2",
      "q_a.size() > 1",
      "q_a.b == 'x'",
      "q_n > 1 ? true : false",
      "[1].exists(x, x > 0)",
    ]) {
      const issues = validate(form(text("q_a"), num("q_n"), text("q_t", { show_if: src })));
      expect(codes(issues)).toContain("condition_unsupported");
    }
    const ok = validate(
      form(
        text("q_a"),
        num("q_n"),
        text("q_t", { show_if: "(q_n >= 1 && !has(q_a)) || q_a in ['x']" }),
      ),
    );
    expect(codes(ok)).not.toContain("condition_unsupported");
  });

  test("type mismatches", () => {
    const base = [num("q_n"), text("q_s"), choice("q_c", ["a", "b"])];
    const mismatch = (src: string) =>
      codes(validate(form(...base, text("q_t", { show_if: src })))).includes(
        "condition_type_mismatch",
      );
    expect(mismatch("q_n == 'high'")).toBe(true);
    expect(mismatch("q_n < 'high'")).toBe(true);
    expect(mismatch("q_s in q_c")).toBe(true);
    expect(mismatch("q_c == ['a']")).toBe(true);
    expect(mismatch("q_s && q_n > 1")).toBe(true);
    expect(mismatch("q_s")).toBe(true);
    expect(mismatch("q_n == 3")).toBe(false);
    expect(mismatch("q_n >= 2.5 && q_s == 'x'")).toBe(false);
    expect(mismatch("q_c in ['a', 'b']")).toBe(false);
  });

  test("option literal not among the question's options suggests the nearest", () => {
    const issues = validate(
      form(choice("q_fuel", ["ev", "petrol"]), text("q_t", { show_if: "q_fuel == 'petro'" })),
    );
    const i = find(issues, "condition_unknown_option");
    expect(i?.severity).toBe("error");
    expect(i?.suggested_fix.description).toContain("petrol");
    const inList = validate(
      form(
        choice("q_fuel", ["ev", "petrol"]),
        text("q_t", { show_if: "q_fuel in ['ev', 'diesel']" }),
      ),
    );
    expect(codes(inList)).toContain("condition_unknown_option");
  });

  test("option show_if is checked too", () => {
    const issues = validate(
      form(choice("q_fuel", ["ev", "petrol"]), {
        ...choice("q_svc", ["a"]),
        options: [{ value: "a", label: "a", show_if: "q_fuell == 'ev'" }],
      }),
    );
    const i = find(issues, "condition_unknown_question");
    expect(i?.location).toEqual({
      questionId: "q_svc",
      optionValue: "a",
      field: "show_if",
    });
  });
});

describe("validate layer 2", () => {
  test("question that can never be shown", () => {
    const issues = validate(form(num("q_n"), text("q_t", { show_if: "q_n < 2 && q_n > 5" })));
    const i = find(issues, "question_never_visible");
    expect(i?.severity).toBe("error");
    expect(i?.location.questionId).toBe("q_t");
    expect(
      codes(validate(form(num("q_n"), text("q_t", { show_if: "q_n < 2 || q_n > 5" })))),
    ).not.toContain("question_never_visible");
  });

  test("only the hidden root of a never-visible subtree is reported", () => {
    const issues = validate(
      form(num("q_n"), text("q_t", { show_if: "q_n < 2 && q_n > 5", children: [text("q_u")] })),
    );
    expect(
      issues.filter((i) => i.code === "question_never_visible").map((i) => i.location.questionId),
    ).toEqual(["q_t"]);
  });

  test("option filters that leave no visible option", () => {
    const f = form(choice("q_fuel", ["ev", "petrol"]), {
      ...choice("q_svc", ["a", "b"]),
      options: [
        { value: "a", label: "a", show_if: "q_fuel == 'ev'" },
        { value: "b", label: "b", show_if: "q_fuel == 'ev'" },
      ],
    });
    const i = find(validate(f), "no_visible_options");
    expect(i?.severity).toBe("error");
    expect(i?.message).toContain("q_fuel = petrol");
    const clean = form(choice("q_fuel", ["ev", "petrol"]), {
      ...choice("q_svc", ["a", "b"]),
      options: [
        { value: "a", label: "a", show_if: "q_fuel == 'ev'" },
        { value: "b", label: "b" },
      ],
    });
    expect(codes(validate(clean))).not.toContain("no_visible_options");
  });

  test("required question that can be hidden", () => {
    const f = form(
      choice("q_fuel", ["ev", "petrol"]),
      text("q_t", { required: true, show_if: "q_fuel == 'ev'" }),
    );
    const i = find(validate(f), "required_but_hidden");
    expect(i?.severity).toBe("warning");
    expect(i?.suggested_fix.description).toContain("q_fuel == 'ev'");
    const mirrored = form(
      choice("q_fuel", ["ev", "petrol"]),
      text("q_t", { required_if: "q_fuel == 'ev'", show_if: "q_fuel == 'ev'" }),
    );
    expect(codes(validate(mirrored))).not.toContain("required_but_hidden");
    const wider = form(
      choice("q_fuel", ["ev", "petrol"]),
      text("q_t", {
        required_if: "q_fuel == 'petrol'",
        show_if: "q_fuel == 'ev'",
      }),
    );
    expect(codes(validate(wider))).toContain("required_but_hidden");
  });

  test("car service variant with < 2 and >= 3 reports the gap at 2", () => {
    const broken = structuredClone(carServiceForm) as {
      sections: { items: { children?: Record<string, unknown>[] }[] }[];
    };
    const kids = broken.sections[1]!.items[0]!.children!;
    kids[0]!.show_if = "q_rating < 2";
    kids[0]!.required_if = "q_rating < 2";
    kids.push({
      id: "q_praise",
      type: "text",
      title: "What went well?",
      show_if: "q_rating >= 3",
    });
    const r = parseForm(broken);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const gaps = validate(r.form).filter((i) => i.code === "condition_gap");
    expect(gaps.map((g) => g.severity)).toEqual(["warning"]);
    expect(gaps[0]!.message).toContain("q_rating = 2");
    expect(gaps[0]!.location.questionId).toBe("q_complaint");
  });

  test("full coverage of a choice is not a gap, a missing option is", () => {
    const covered = form(
      choice("q_fuel", ["ev", "petrol"]),
      text("q_a", { show_if: "q_fuel == 'ev'" }),
      text("q_b", { show_if: "q_fuel == 'petrol'" }),
    );
    expect(codes(validate(covered))).not.toContain("condition_gap");
    const gap = form(
      choice("q_fuel", ["ev", "petrol", "diesel"]),
      text("q_a", { show_if: "q_fuel == 'ev'" }),
      text("q_b", { show_if: "q_fuel == 'petrol'" }),
    );
    expect(find(validate(gap), "condition_gap")?.message).toContain("q_fuel = diesel");
  });

  test("paths longer than 30 visible questions", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => text(`q_t${i}`));
    expect(codes(validate(form(...many(31))))).toContain("path_too_long");
    expect(codes(validate(form(...many(30))))).not.toContain("path_too_long");
  });

  test("caps exploration and says so", () => {
    const ids = ["q_a", "q_b", "q_c", "q_d", "q_e"];
    const values = ["o1", "o2", "o3", "o4", "o5", "o6"];
    const f = form(
      ...ids.map((id) => choice(id, values)),
      text("q_z", { show_if: ids.map((id) => `${id} == 'o1'`).join(" && ") }),
    );
    const issues = validate(f);
    expect(find(issues, "exploration_capped")?.severity).toBe("suggestion");
    expect(
      codes(validate(form(choice("q_a", values), text("q_z", { show_if: "q_a == 'o1'" })))),
    ).not.toContain("exploration_capped");
  });

  test("order is deterministic", () => {
    const f = form(
      num("q_n"),
      text("q_t", { show_if: "q_n < 2 && q_n > 5" }),
      text("q_u", { show_if: "q_x" }),
    );
    expect(validate(f)).toEqual(validate(f));
  });
});

describe("validate: params", () => {
  test("carry the values the message is built from", () => {
    const syntax = find(
      validate(form(num("q_a"), text("q_b", { show_if: "q_a ==" }))),
      "condition_syntax",
    );
    expect(syntax?.params).toMatchObject({
      questionId: "q_b",
      field: "show_if",
      source: "q_a ==",
    });
    expect(typeof syntax?.params.line).toBe("number");

    const unknownQ = find(
      validate(form(num("q_rating"), text("q_b", { show_if: "q_ratng < 2" }))),
      "condition_unknown_question",
    );
    expect(unknownQ?.params).toMatchObject({
      name: "q_ratng",
      nearest: "q_rating",
    });

    const unknownOpt = find(
      validate(form(choice("q_c", ["red", "blue"]), text("q_t", { show_if: "q_c == 'rde'" }))),
      "condition_unknown_option",
    );
    expect(unknownOpt?.params).toMatchObject({
      value: "rde",
      targetQuestionId: "q_c",
      options: ["red", "blue"],
      nearest: "red",
    });

    const cycle = find(
      validate(form(text("q_a", { show_if: "has(q_b)" }), text("q_b", { show_if: "has(q_a)" }))),
      "condition_cycle",
    );
    expect(cycle?.params).toEqual({ questionIds: ["q_a", "q_b"] });

    const never = find(
      validate(form(num("q_n"), text("q_t", { show_if: "q_n < 2 && q_n > 5" }))),
      "question_never_visible",
    );
    expect(never?.params).toEqual({
      questionId: "q_t",
      source: "q_n < 2 && q_n > 5",
    });
  });

  test("every produced issue has params and a known code", () => {
    const issues = validate(
      form(
        text("q_a", { show_if: "q_x ==" }),
        text("q_b", { show_if: "q_zz == 1" }),
        text("q_c", { show_if: "q_c == 'x'" }),
        num("q_n"),
        text("q_t", { show_if: "q_n < 2 && q_n > 5" }),
        text("q_m", { show_if: "q_n == 'a'" }),
      ),
    );
    expect(issues.length).toBeGreaterThan(3);
    for (const i of issues) {
      expect(ISSUE_CODES).toContain(i.code);
      expect(Object.keys(i.params).length).toBeGreaterThan(0);
    }
  });
});
