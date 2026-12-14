import { beforeEach, describe, expect, test } from "bun:test";

import { db } from "./services";
import { setupForm } from "./public-test-support";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

describe("validation rules", () => {
  test("a submit failing a rule gives 422 with the rule's message and stores nothing", async () => {
    const s = await setupForm([
      { id: "q_total", type: "number", title: "Total staff", required: true },
      {
        id: "q_it",
        type: "number",
        title: "IT staff",
        validations: [{ rule: "q_it <= q_total", message: "IT staff cannot exceed total staff" }],
      },
    ]);
    await s.publishForm();
    const { token } = await s.startPartial();

    await s.save(token, { q_total: 10, q_it: 12 });
    const bad = await s.submit(token);
    expect(bad.status).toBe(422);
    expect(await bad.json()).toEqual({
      errors: [{ questionId: "q_it", message: "IT staff cannot exceed total staff" }],
    });
    expect(await db.response.count()).toBe(0);

    await s.save(token, { q_total: 10, q_it: 4 });
    expect((await s.submit(token)).status).toBe(201);
  });
});
