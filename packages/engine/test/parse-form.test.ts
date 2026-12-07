import { describe, expect, test } from "bun:test";
import { answerKind, parseForm } from "../src/index";
import { carServiceForm } from "./fixtures/car-service";

const text = (id: string, extra: object = {}) => ({ id, type: "text", title: id, ...extra });
const wrap = (...questions: unknown[]) => ({
  schemaVersion: 1,
  title: "T",
  sections: [{ id: "s_a", title: "A", questions }],
});

describe("parseForm", () => {
  test("accepts the car service fixture", () => {
    const r = parseForm(carServiceForm);
    expect(r.ok).toBe(true);
  });

  test("rejects non-objects and wrong schemaVersion with readable paths", () => {
    expect(parseForm(null).ok).toBe(false);
    const r = parseForm({ ...(carServiceForm as object), schemaVersion: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === "schemaVersion")).toBe(true);
  });

  test("rejects bad ids with the path of the offender", () => {
    const r = parseForm(wrap(text("q_ok"), text("Q_Bad")));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const e = r.errors.find((e) => e.path === "sections[0].questions[1].id");
      expect(e).toBeDefined();
      expect(e?.message).toContain("q_");
    }
    const s = parseForm({ ...wrap(), sections: [{ id: "x_a", title: "A", questions: [] }] });
    expect(s.ok).toBe(false);
  });

  test("rejects an unknown question type and names the valid ones", () => {
    const r = parseForm(wrap({ id: "q_a", type: "hologram", title: "x" }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const e = r.errors.find((e) => e.path.startsWith("sections[0].questions[0]"));
      expect(e?.message).toContain("single_choice");
    }
  });

  test("rejects unknown keys (typos such as showIf)", () => {
    const r = parseForm(wrap(text("q_a", { showIf: "true" })));
    expect(r.ok).toBe(false);
  });

  test("rejects choice questions without options or with a bad option value", () => {
    expect(parseForm(wrap({ id: "q_a", type: "single_choice", title: "x", options: [] })).ok).toBe(
      false,
    );
    expect(
      parseForm(
        wrap({
          id: "q_a",
          type: "single_choice",
          title: "x",
          options: [{ value: "Has Space", label: "x" }],
        }),
      ).ok,
    ).toBe(false);
  });

  test("rejects invalid nested children with the nested path", () => {
    const r = parseForm(wrap(text("q_a", { children: [text("bad")] })));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.path).toBe("sections[0].questions[0].children[0].id");
  });

  test("rejects duplicate question ids, including across nesting and sections", () => {
    const r = parseForm(wrap(text("q_a", { children: [text("q_b")] }), text("q_b")));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.message).toContain("q_b");
    const two = parseForm({
      ...wrap(text("q_a")),
      sections: [
        { id: "s_a", title: "A", questions: [text("q_a")] },
        { id: "s_b", title: "B", questions: [text("q_a")] },
      ],
    });
    expect(two.ok).toBe(false);
  });

  test("rejects duplicate section ids and duplicate option values within a question", () => {
    const sec = parseForm({
      ...wrap(),
      sections: [
        { id: "s_a", title: "A", questions: [] },
        { id: "s_a", title: "B", questions: [] },
      ],
    });
    expect(sec.ok).toBe(false);
    const opt = parseForm(
      wrap({
        id: "q_a",
        type: "single_choice",
        title: "x",
        options: [
          { value: "a", label: "A" },
          { value: "a", label: "A2" },
        ],
      }),
    );
    expect(opt.ok).toBe(false);
    if (!opt.ok) expect(opt.errors[0]?.message).toContain('"a"');
  });

  test("same option value in different questions is fine", () => {
    const opts = [{ value: "a", label: "A" }];
    const r = parseForm(
      wrap(
        { id: "q_a", type: "single_choice", title: "x", options: opts },
        { id: "q_b", type: "single_choice", title: "x", options: opts },
      ),
    );
    expect(r.ok).toBe(true);
  });
});

describe("answerKind", () => {
  test("gives the CEL-facing kind of each question type", () => {
    expect(answerKind({ id: "q_a", type: "text", title: "x" })).toBe("string");
    expect(answerKind({ id: "q_a", type: "number", title: "x" })).toBe("number");
    expect(
      answerKind({
        id: "q_a",
        type: "single_choice",
        title: "x",
        options: [{ value: "a", label: "A" }],
      }),
    ).toBe("string");
  });
});
