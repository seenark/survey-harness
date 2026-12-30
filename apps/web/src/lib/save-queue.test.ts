import { describe, expect, test } from "bun:test";
import type { Answers } from "@coforms/engine";

import {
  MAX_RETRY_DELAY_MS,
  createSaveQueue,
  safeStorage,
  type KeyValueStore,
  type SaveFailure,
  type SaveStatus,
  type Unsaved,
} from "./save-queue";

/** What the server does with a save. */
function merge(saved: Answers, changes: Unsaved["answers"]): Answers {
  return Object.fromEntries(
    Object.entries({ ...saved, ...changes }).filter(([, value]) => value !== null),
  ) as Answers;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function memory(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

/** A queue over a hand-driven server and clock; the first save creates the token "t1". */
function harness(storage: KeyValueStore = memory()) {
  const requests: {
    answers: Unsaved["answers"];
    ok: () => void;
    fail: (kind?: SaveFailure) => void;
  }[] = [];
  const timers = new Set<{ run: () => void; ms: number }>();
  let server: Answers = {};
  let status: SaveStatus = "idle";
  const queue = createSaveQueue({
    slug: "car",
    storage,
    owner: () => null,
    send: (take) =>
      new Promise<void>((resolve, reject) => {
        queue.bind("t1");
        const answers = take();
        requests.push({
          answers,
          ok: () => {
            server = merge(server, answers);
            resolve();
          },
          fail: (kind = "retry") => reject(kind),
        });
      }),
    failed: (error) => error as SaveFailure,
    onStatus: (next) => (status = next),
    schedule: (run, ms) => {
      const timer = { run, ms };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
  });
  return {
    queue,
    storage,
    requests,
    server: () => server,
    status: () => status,
    delays: () => [...timers].map((t) => t.ms),
    elapse() {
      const due = [...timers];
      for (const timer of due) {
        timers.delete(timer);
        timer.run();
      }
    },
  };
}

describe("save queue", () => {
  test("a slow first save never wins over newer edits, and only one save is in flight", async () => {
    const h = harness();
    h.queue.open(null, {});
    h.queue.change({ name: "A" });
    h.elapse();
    h.queue.change({ name: "Ad" });
    h.elapse();
    h.queue.change({ name: "Ada" });
    h.elapse();
    expect(h.requests).toHaveLength(1);

    h.requests[0]!.ok();
    await tick();
    expect(h.status()).not.toBe("saved");
    expect(h.requests).toHaveLength(2);
    h.requests[1]!.ok();
    await tick();
    expect(h.server()).toEqual({ name: "Ada" });
    expect(h.status()).toBe("saved");

    h.queue.change({ name: "Ada L" });
    expect(h.status()).not.toBe("saved");
  });

  test("text survives a reload before a token exists and after", async () => {
    const h = harness();
    h.queue.open(null, {});
    h.queue.change({ name: "Ada" });
    const early = harness(h.storage);
    expect(early.queue.open(null, {}).answers).toEqual({ name: "Ada" });

    h.elapse();
    h.requests[0]!.ok();
    await tick();
    h.queue.change({ name: "Ada", note: "hi" });
    h.queue.move("s2");
    const late = harness(h.storage);
    const opened = late.queue.open("t1", { name: "Ada" }, "s1");
    expect(opened).toMatchObject({ answers: { name: "Ada", note: "hi" }, sectionId: "s2" });
    expect(late.requests[0]!.answers).toEqual({ note: "hi" });
  });

  test("an entry goes only with the save that carried it, and a cleared answer stays cleared", async () => {
    const h = harness();
    h.queue.open("t1", { name: "old", note: "x" });
    h.queue.change({ name: "new", note: "x" });
    h.elapse();
    h.queue.change({ name: "newer" });
    h.requests[0]!.ok();
    await tick();

    // Only what that save did not carry is laid over the server's answers.
    const reloaded = harness(h.storage);
    expect(reloaded.queue.open("t1", { name: "server", note: "x", other: "y" }).answers).toEqual({
      name: "newer",
      other: "y",
    });
  });

  test("a save carries only what changed, with null for a cleared answer", async () => {
    const h = harness();
    h.queue.open("t1", { name: "Ada", note: "x", age: 3 });
    h.queue.change({ name: "Ada L", age: 3 });
    h.elapse();
    expect(h.requests[0]!.answers).toEqual({ name: "Ada L", note: null });
  });

  test("answers the page opened with are saved with the first change", async () => {
    const h = harness();
    h.queue.open(null, { email: "a@example.com", team: "red" });
    h.queue.change({ email: "a@example.com", team: "red", name: "Ada" });
    // A Member's earlier Partial response: what it holds beats a prefill nobody touched.
    expect(h.queue.bind("t1", { team: "blue" })).toEqual({
      email: "a@example.com",
      team: "blue",
      name: "Ada",
    });
    h.queue.now();
    expect(h.requests[0]!.answers).toEqual({ email: "a@example.com", name: "Ada" });
  });

  test("changes for one Partial response are never laid over another", () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.change({ name: "Ada" });
    expect(harness(h.storage).queue.open("t2", {}).answers).toEqual({});
    expect(harness(h.storage).queue.open(null, {}).answers).toEqual({});
  });

  test("a failed save retries with growing, capped delays, and at once when told", async () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.change({ name: "Ada" });
    h.elapse();
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      h.requests.at(-1)!.fail();
      await tick();
      expect(h.status()).toBe("retrying");
      delays.push(...h.delays());
      h.elapse();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, MAX_RETRY_DELAY_MS]);

    h.requests.at(-1)!.fail();
    await tick();
    const before = h.requests.length;
    h.queue.now();
    expect(h.requests).toHaveLength(before + 1);
    h.requests.at(-1)!.ok();
    await tick();
    expect(h.status()).toBe("saved");
    expect(h.delays()).toEqual([]);
  });

  test("too large is not retried until the answers change", async () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.change({ sign: "big" });
    h.elapse();
    h.requests[0]!.fail("too_large");
    await tick();
    expect(h.status()).toBe("too_large");
    expect(h.delays()).toEqual([]);
    h.queue.change({ sign: "small" });
    h.elapse();
    expect(h.requests[1]!.answers).toEqual({ sign: "small" });
  });

  test("nothing is sent after the Partial response is gone", async () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.change({ name: "Ada" });
    h.elapse();
    h.queue.change({ name: "Ada L" });
    h.requests[0]!.fail("gone");
    await tick();
    h.queue.release();
    h.elapse();
    expect(h.requests).toHaveLength(1);
  });

  test("flush waits for every change and rejects when saving fails", async () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.change({ name: "Ada" });
    h.elapse();
    h.queue.change({ name: "Ada L" });
    let done = false;
    const flushed = h.queue.flush().then(() => (done = true));
    h.requests[0]!.ok();
    await tick();
    expect(done).toBe(false);
    h.requests[1]!.ok();
    await flushed;

    const failing = h.queue.flush();
    await tick();
    h.requests.at(-1)!.fail();
    await expect(failing).rejects.toBe("retry");
  });

  test("changes during a submit are not sent, and clearing drops them", () => {
    const h = harness();
    h.queue.open("t1", {});
    h.queue.hold();
    h.queue.change({ name: "late" });
    h.elapse();
    h.queue.now();
    h.queue.clear();
    h.queue.release();
    expect(h.requests).toHaveLength(0);
    expect(harness(h.storage).queue.open("t1", {}).answers).toEqual({});
  });

  test("saving works when storage throws", async () => {
    const h = harness(
      safeStorage(() => {
        throw new Error("denied");
      }),
    );
    h.queue.open(null, {});
    h.queue.change({ name: "Ada" });
    h.elapse();
    h.requests[0]!.ok();
    await tick();
    expect(h.server()).toEqual({ name: "Ada" });
    expect(h.status()).toBe("saved");
  });

  test("a value that no longer fits in storage does not leave the older one behind", () => {
    const store = memory();
    const full = safeStorage(() => ({
      ...store,
      setItem: (k: string, v: string) => {
        if (v.length > 50) throw new Error("quota");
        store.setItem(k, v);
      },
    }));
    full.setItem("k", "old");
    full.setItem("k", "x".repeat(100));
    expect(full.getItem("k")).toBeNull();
  });
});
