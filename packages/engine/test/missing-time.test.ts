import { describe, expect, test } from "bun:test";

import { cleanSubmission, parseForm, simulate } from "../src";

const r = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_main",
      title: "Main",
      items: [
        {
          id: "q_when",
          type: "datetime",
          title: "When",
          minDate: "2026-01-10",
          maxDate: "2026-01-20",
        },
        {
          id: "q_pick",
          type: "multi_choice",
          title: "Pick",
          options: [
            { value: "a", label: "A" },
            { value: "secret", label: "S", show_if: "q_when == 'never'" },
          ],
        },
      ],
    },
  ],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const { form } = r;

const codeOf = (value: string) => {
  const s = cleanSubmission(form, { q_when: value });
  return s.ok ? "accepted" : s.invalid[0]?.code;
};

describe("a date-and-time answer without a time", () => {
  test("is refused by asking for the time", () => {
    expect(codeOf("2026-01-15")).toBe("time_required");
  });

  test("still has to be inside the date range", () => {
    expect(codeOf("2026-01-09")).toBe("date_min");
    expect(codeOf("2026-01-21")).toBe("date_max");
  });

  test("midnight chosen on purpose is accepted", () => {
    expect(codeOf("2026-01-15T00:00")).toBe("accepted");
  });
});

test("a selection of only hidden options does not count as answered", () => {
  expect(simulate(form, { q_pick: ["secret"] }).answeredQuestions).toEqual([]);
  expect(simulate(form, { q_pick: ["a", "secret"] }).answeredQuestions).toEqual(["q_pick"]);
});
