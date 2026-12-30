import { expect, test } from "bun:test";

import { connectLive, type LiveEnv } from "./live-source";
import { connectWorkspaceEvents, type WorkspaceEvent } from "./workspace-events";

class FakeSource extends EventTarget {
  readyState = 0;
  close() {
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  /** What the browser does on a non-200 answer: closes for good. */
  refuse() {
    this.readyState = 2;
    this.dispatchEvent(new Event("error"));
  }
}

function fakeEnv() {
  const sources: FakeSource[] = [];
  const timers = new Map<number, { run: () => void; ms: number }>();
  const network = new EventTarget();
  let next = 0;
  const env: LiveEnv = {
    open: () => {
      const source = new FakeSource();
      sources.push(source);
      return source;
    },
    setTimeout: (run, ms) => {
      timers.set(++next, { run, ms });
      return next;
    },
    clearTimeout: (id) => void timers.delete(id as number),
    network,
  };
  /** Runs the one pending timer and returns its delay. */
  const tick = () => {
    const [[id, timer]] = [...timers] as [[number, { run: () => void; ms: number }]];
    timers.delete(id);
    timer.run();
    return timer.ms;
  };
  return { env, sources, timers, network, tick, last: () => sources.at(-1)! };
}

test("recreates a refused stream with growing, capped delays and reports missed events", () => {
  const fake = fakeEnv();
  const opened: boolean[] = [];
  connectLive(
    "/events",
    { types: [], onEvent: () => {}, onOpen: (missed) => opened.push(missed) },
    fake.env,
  );
  const delays = Array.from({ length: 7 }, () => {
    fake.last().refuse();
    return fake.tick();
  });
  expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  fake.last().open();
  expect(opened).toEqual([true]);
  fake.last().refuse();
  expect(fake.tick()).toBe(1000);
});

test("retries at once when the network returns, and stops on cleanup", () => {
  const fake = fakeEnv();
  const stop = connectLive("/events", { types: [], onEvent: () => {}, onOpen: () => {} }, fake.env);
  fake.network.dispatchEvent(new Event("online"));
  expect(fake.sources).toHaveLength(1);
  fake.last().refuse();
  fake.network.dispatchEvent(new Event("online"));
  expect(fake.sources).toHaveLength(2);
  expect(fake.timers.size).toBe(0);
  fake.last().refuse();
  stop();
  fake.network.dispatchEvent(new Event("online"));
  expect(fake.sources).toHaveLength(2);
  expect(fake.timers.size).toBe(0);
});

test("workspace events named after their type reach the lists", () => {
  const fake = fakeEnv();
  const events: WorkspaceEvent[] = [];
  let reconnects = 0;
  connectWorkspaceEvents(
    (e) => events.push(e),
    () => reconnects++,
    fake.env,
  );
  fake.last().open();
  const data = JSON.stringify({ type: "form_created", formId: "f1" });
  fake.last().dispatchEvent(new MessageEvent("form_created", { data }));
  expect(events).toEqual([{ type: "form_created", formId: "f1" }]);
  expect(reconnects).toBe(0);
  fake.last().refuse();
  fake.tick();
  fake.last().open();
  expect(reconnects).toBe(1);
});
