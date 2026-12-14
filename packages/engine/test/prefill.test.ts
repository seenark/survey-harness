import { describe, expect, test } from "bun:test";
import { parseForm, prefillFromMember, prefillFromParams, type Form } from "../src/index";

const opts = (...v: string[]) => v.map((value) => ({ value, label: value }));
const form = (): Form => {
  const r = parseForm({
    schemaVersion: 1,
    title: "T",
    sections: [
      {
        id: "s_a",
        title: "A",
        items: [
          { type: "text", id: "q_name", title: "n", prefill_from_url: true },
          { type: "text", id: "q_plain", title: "p" },
          { type: "number", id: "q_age", title: "a", min: 0, prefill_from_url: true },
          { type: "email", id: "q_mail", title: "m", prefill_from_url: true },
          {
            type: "multi_choice",
            id: "q_tags",
            title: "t",
            prefill_from_url: true,
            options: opts("a", "b", "c"),
          },
          {
            type: "single_choice",
            id: "q_plan",
            title: "pl",
            prefill_from_url: true,
            options: [...opts("free"), { value: "pro", label: "pro", show_if: 'q_name == "vip"' }],
          },
        ],
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.form;
};

describe("prefillFromParams", () => {
  test("fills valid values and parses numbers and multi choice", () => {
    expect(prefillFromParams(form(), { q_name: "Ann", q_age: "30", q_tags: "a, c" })).toEqual({
      q_name: "Ann",
      q_age: 30,
      q_tags: ["a", "c"],
    });
  });
  test("ignores questions without prefill_from_url and drops invalid values", () => {
    expect(
      prefillFromParams(form(), { q_plain: "x", q_age: "-1", q_mail: "nope", q_tags: "a,zzz" }),
    ).toEqual({});
  });
  test("drops a value naming a hidden option, keeps it once the option is visible", () => {
    expect(prefillFromParams(form(), { q_plan: "pro" })).toEqual({});
    expect(prefillFromParams(form(), { q_plan: "pro", q_name: "vip" })).toEqual({
      q_plan: "pro",
      q_name: "vip",
    });
  });
});

describe("prefillFromMember", () => {
  const memberForm = () => {
    const r = parseForm({
      schemaVersion: 1,
      title: "T",
      sections: [
        {
          id: "s_a",
          title: "A",
          items: [
            { type: "email", id: "q_mail", title: "m", prefill_from_member: "email" },
            { type: "text", id: "q_name", title: "n", prefill_from_member: "name" },
            { type: "text", id: "q_wrong", title: "w", prefill_from_member: "email" },
            { type: "text", id: "q_plain", title: "p" },
          ],
        },
      ],
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    return r.form;
  };

  test("fills email and name questions from the profile, skipping mismatched and plain ones", () => {
    expect(prefillFromMember(memberForm(), { email: "a@b.co", name: "Ada" })).toEqual({
      q_mail: "a@b.co",
      q_name: "Ada",
    });
  });

  test("a profile value that fails the answer schema is skipped", () => {
    expect(prefillFromMember(memberForm(), { email: "not-an-email", name: "Ada" })).toEqual({
      q_name: "Ada",
    });
  });
});
