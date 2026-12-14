import { describe, expect, test } from "bun:test";
import { parseForm } from "@coforms/engine";

import { collectErrors } from "./collect-errors";

const r = parseForm({
  schemaVersion: 1,
  title: "T",
  sections: [
    {
      id: "s_main",
      title: "Main",
      items: [
        { id: "q_req", type: "text", title: "Req", required: true },
        {
          id: "q_n",
          type: "number",
          title: "N",
          validations: [{ rule: "q_n <= 5", message: "Too big" }],
        },
      ],
    },
  ],
});
if (!r.ok) throw new Error(JSON.stringify(r.errors));
const form = r.form;

describe("collectErrors", () => {
  test("empty required and a failing rule are both returned", () => {
    const e = collectErrors(form, { q_n: 9 });
    expect(e.q_req?.code).toBe("required");
    expect(e.q_n?.message).toBe("Too big");
  });

  test("scope drops other pages", () => {
    expect(Object.keys(collectErrors(form, { q_n: 9 }, new Set(["q_n"])))).toEqual(["q_n"]);
  });

  test("clean answers give none", () => {
    expect(collectErrors(form, { q_req: "x", q_n: 1 })).toEqual({});
  });
});
