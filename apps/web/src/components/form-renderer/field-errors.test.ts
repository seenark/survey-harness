import { describe, expect, test } from "bun:test";
import { parseForm, type Answers } from "@coforms/engine";

import { collectErrors } from "./collect-errors";
import {
  initialErrors,
  leaveQuestion,
  pressButton,
  syncErrors,
  visibleErrors,
  type ErrorState,
} from "./field-errors";
import type { FieldError } from "./strings";

const r = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_main",
      title: "Main",
      items: [
        { id: "q_email", type: "email", title: "Email", required: true },
        { id: "q_total", type: "number", title: "Total" },
        {
          id: "q_part",
          type: "number",
          title: "Part",
          validations: [{ rule: "q_part <= q_total", message: "Too big" }],
        },
      ],
    },
  ],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const form = r.form;

const shown = (s: ErrorState) => visibleErrors(form, s.answers, s);
const answer = (s: ErrorState, answers: Answers) => syncErrors(form, s, answers, s.errors);
const press = (s: ErrorState) => pressButton(s, collectErrors(form, s.answers));

describe("when an error shows", () => {
  test("not while first typing, then on leaving, until the answer is right", () => {
    let s = answer(initialErrors(form, {}, undefined), { q_email: "a" });
    expect(shown(s)).toEqual({});
    s = leaveQuestion(s, "q_email");
    expect(shown(s).q_email?.code).toBe("email");
    s = answer(s, { q_email: "a@b.co" });
    expect(shown(s)).toEqual({});
  });

  test("leaving an empty required question is silent; a press reports it", () => {
    let s = leaveQuestion(initialErrors(form, {}, undefined), "q_email");
    expect(shown(s)).toEqual({});
    s = press(s);
    expect(shown(s).q_email?.code).toBe("required");
  });

  test("a question emptied while it shows an error is still required", () => {
    let s = press(initialErrors(form, {}, undefined));
    s = answer(s, { q_email: "a" });
    expect(shown(s).q_email?.code).toBe("email");
    s = answer(s, {});
    expect(shown(s).q_email?.code).toBe("required");
  });

  test("a question emptied after its answer was right waits for the next press", () => {
    let s = press(initialErrors(form, {}, undefined));
    s = answer(answer(s, { q_email: "a@b.co" }), {});
    expect(shown(s)).toEqual({});
    expect(shown(press(s)).q_email?.code).toBe("required");
  });

  test("an optional question emptied while it shows an error is fine", () => {
    let s = leaveQuestion(initialErrors(form, { q_total: 1, q_part: 5 }, undefined), "q_part");
    expect(shown(s).q_part?.message).toBe("Too big");
    s = answer(s, { q_total: 1 });
    expect(shown(s)).toEqual({});
  });

  test("a rule error waits for its owner and follows the question it reads", () => {
    let s = initialErrors(form, { q_total: 1, q_part: 5 }, undefined);
    s = leaveQuestion(s, "q_total");
    expect(shown(s)).toEqual({});
    s = leaveQuestion(s, "q_part");
    expect(shown(s).q_part?.message).toBe("Too big");
    s = answer(s, { q_total: 9, q_part: 5 });
    expect(shown(s)).toEqual({});
    s = answer(s, { q_total: 2, q_part: 5 });
    expect(shown(s).q_part?.message).toBe("Too big");
  });

  test("a server refusal falls only when its own answer changes", () => {
    const errors: Record<string, FieldError> = {
      q_email: { message: "Taken" },
      q_total: { message: "Closed" },
    };
    const answers = { q_email: "a@b.co", q_total: 1 };
    let s = syncErrors(form, initialErrors(form, answers, undefined), answers, errors);
    s = answer(s, { ...answers, q_part: 1 });
    expect(Object.keys(shown(s))).toEqual(["q_email", "q_total"]);
    s = answer(s, { ...answers, q_total: 2 });
    expect(Object.keys(shown(s))).toEqual(["q_email"]);
  });
});
