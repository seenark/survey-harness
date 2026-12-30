import { beforeEach, describe, expect, test } from "bun:test";

import { setupForm } from "./public-test-support";
import { db } from "./services";
import { resetDb } from "./test-support";

beforeEach(() => resetDb(db));

const QUESTIONS = [
  { id: "q_sign", type: "signature", title: "Signature" },
  { id: "q_note", type: "long_text", title: "Note" },
];

const PREFIX = "data:image/png;base64,";
// The engine's limits on a drawn signature and a long text, in characters.
const SIGNATURE_LENGTH = 300_000;
const NOTE_LENGTH = 20_000;

describe("size of saved answers", () => {
  test("a signature at the engine's limit saves and submits beside long text", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    const answers = {
      q_sign: PREFIX + "A".repeat(SIGNATURE_LENGTH - PREFIX.length),
      q_note: "ก".repeat(NOTE_LENGTH),
    };
    expect((await s.save(token, answers)).status).toBe(200);
    expect((await s.submit(token)).status).toBe(201);
  });

  test("answers over 1 MiB are refused with 413", async () => {
    const s = await setupForm(QUESTIONS);
    await s.publishForm();
    const { token } = await s.startPartial();
    expect((await s.save(token, { q_note: "x".repeat(1024 * 1024) })).status).toBe(413);
  });
});
