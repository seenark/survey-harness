import { describe, expect, test } from "bun:test";

import type { Me } from "./me";
import { openForm, partialFollower, rememberPartial, type PartialNetwork } from "./open-form";
import { PartialExpiredError, PartialNotFoundError, type LoadedPartial } from "./public-api";
import { createSaveQueue, type KeyValueStore } from "./save-queue";

const ada: Me = {
  user: { id: "ada", name: "Ada", email: "a@example.com", image: null },
  workspace: null,
};
const bo: Me = { user: { ...ada.user, id: "bo" }, workspace: null };

function memory(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const partial = (answers: LoadedPartial["answers"]) => ({ answers, files: [] }) as never;
const stored = (storage: KeyValueStore) => storage.getItem("coforms:partial:car");

/** A server with one Member; `token` is what their Partial response answers to. */
function server(state: { token: string | null; answers: LoadedPartial["answers"]; me: Me | null }) {
  let rotations = 0;
  const network: PartialNetwork = {
    fetchMe: async () => state.me,
    resumeMemberPartial: async (_slug, token) => {
      if (!state.token) return null;
      if (token !== state.token) state.token = `t${++rotations + 1}`;
      return { token: state.token };
    },
    fetchPartial: async (token) => {
      if (token !== state.token) throw new PartialNotFoundError();
      return partial(state.answers);
    },
    forkPartial: async () => {
      throw new PartialNotFoundError();
    },
  };
  return network;
}

const open = (storage: KeyValueStore, network: PartialNetwork, link: string | null = null) =>
  openForm({ slug: "car", link, storage, network });

/** A queue that already holds `name` unsaved under `token`, as after a closed tab. */
function leftBehind(storage: KeyValueStore, token: string) {
  const queue = createSaveQueue({
    slug: "car",
    storage,
    send: async () => {},
    failed: () => "retry",
    onStatus: () => {},
    schedule: () => () => {},
  });
  queue.open(token, {});
  queue.change({ name: "Ada" });
}

describe("opening a Form", () => {
  test("a failed load keeps the token, and trying again opens the answers", async () => {
    const storage = memory();
    rememberPartial(storage, "car", "t1", null);
    const network = server({ token: "t1", answers: { age: 3 }, me: null });
    const broken: PartialNetwork = {
      ...network,
      fetchPartial: async () => {
        throw new Error("500");
      },
    };
    expect(await open(storage, broken)).toEqual({ kind: "failed" });
    const offline: PartialNetwork = {
      ...network,
      fetchMe: async () => {
        throw new TypeError("network");
      },
    };
    expect(await open(storage, offline)).toEqual({ kind: "failed" });
    expect(stored(storage)).toBe("t1");
    expect(await open(storage, network)).toMatchObject({ kind: "resumed", token: "t1" });
  });

  test("only a 404 or 410 for the stored token removes it, and only 410 is expired", async () => {
    for (const [error, reason] of [
      [new PartialNotFoundError(), "missing"],
      [new PartialExpiredError(), "expired"],
    ] as const) {
      const storage = memory();
      rememberPartial(storage, "car", "t1", null);
      const network = server({ token: "t1", answers: {}, me: null });
      network.fetchPartial = async () => {
        throw error;
      };
      expect(await open(storage, network)).toMatchObject({ kind: "gone", reason });
      expect(stored(storage)).toBeNull();
    }
  });

  test("a broken link says so and opens the browser's own answers", async () => {
    const storage = memory();
    rememberPartial(storage, "car", "t1", null);
    const network = server({ token: "t1", answers: {}, me: null });
    expect(await open(storage, network, "bad")).toMatchObject({
      kind: "resumed",
      brokenLink: true,
      token: "t1",
    });
    expect(await open(memory(), network, "bad")).toMatchObject({
      kind: "fresh",
      brokenLink: true,
    });
    expect(stored(storage)).toBe("t1");
  });

  test("unsaved changes follow a Member's new token, never to another Member", async () => {
    for (const [me, carryFrom] of [
      [ada, "t1"],
      [bo, undefined],
    ] as const) {
      const storage = memory();
      rememberPartial(storage, "car", "t1", ada);
      leftBehind(storage, "t1");
      const network = server({ token: "other", answers: {}, me });
      const opening = await open(storage, network);
      expect(opening).toMatchObject({ kind: "resumed", token: "t2" });
      expect("carryFrom" in opening && opening.carryFrom).toBe(carryFrom ?? false);
    }
  });
});

describe("a token another device replaced", () => {
  /** Device A holds "t1"; its saves go to `state`, as `server` sees it. */
  function device(state: Parameters<typeof server>[0]) {
    const network = server(state);
    let token: string | null = "t1";
    let status = "";
    const onPartial = partialFollower({
      slug: "car",
      network,
      current: () => token,
      member: () => ada,
      moved: (from, to, loaded) => {
        token = to;
        queue.bind(to, loaded.answers, from);
      },
    });
    const queue = createSaveQueue({
      slug: "car",
      storage: memory(),
      send: async () => {
        await onPartial(token!, async (own) => {
          if (own !== state.token) throw new PartialNotFoundError();
          state.answers = queue.current();
        });
      },
      failed: (error) => (error instanceof PartialNotFoundError ? "gone" : "retry"),
      onStatus: (next) => (status = next),
      schedule: () => () => {},
    });
    queue.open("t1", { name: "Ada", note: "x" });
    return { queue, status: () => status };
  }

  test("the next save resumes and keeps both devices' changes, the last save winning", async () => {
    const state = { token: "b", answers: { name: "Ada", note: "from B", age: 3 }, me: ada };
    const a = device(state);
    a.queue.change({ name: "Ada L", note: "x" });
    await a.queue.flush();
    expect(state.answers).toEqual({ name: "Ada L", note: "from B", age: 3 });
    expect(a.status()).toBe("saved");
  });

  test("a Partial response submitted elsewhere is gone", async () => {
    const a = device({ token: null, answers: {}, me: ada });
    a.queue.change({ name: "Ada L", note: "x" });
    await expect(a.queue.flush()).rejects.toBeInstanceOf(PartialNotFoundError);
  });
});
