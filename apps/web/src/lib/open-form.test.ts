import { describe, expect, test } from "bun:test";

import type { Me } from "./me";
import { openForm, partialFollower, rememberPartial, type PartialNetwork } from "./open-form";
import { PartialExpiredError, PartialNotFoundError, type LoadedPartial } from "./public-api";
import { createSaveQueue, type KeyValueStore, type Unsaved } from "./save-queue";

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

const merge = (saved: LoadedPartial["answers"], changes: Unsaved["answers"]) =>
  Object.fromEntries(
    Object.entries({ ...saved, ...changes }).filter(([, value]) => value !== null),
  ) as LoadedPartial["answers"];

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
function leftBehind(storage: KeyValueStore, token: string | null, me: Me | null = null) {
  const queue = createSaveQueue({
    slug: "car",
    storage,
    owner: () => me?.user.id ?? null,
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
      [bo, null],
    ] as const) {
      const storage = memory();
      rememberPartial(storage, "car", "t1", ada);
      leftBehind(storage, "t1");
      const network = server({ token: "other", answers: {}, me });
      const opening = await open(storage, network);
      expect(opening).toMatchObject({ kind: "resumed", token: "t2" });
      expect("carryFrom" in opening && opening.carryFrom).toBe(carryFrom);
    }
  });
});

describe("a shared browser", () => {
  /** Anyone can start; only Members in `linked` have a Partial response on the server. */
  function shared(who: { me: Me | null }, linked: Record<string, string> = {}) {
    const network: PartialNetwork = {
      fetchMe: async () => who.me,
      resumeMemberPartial: async () => {
        const token = linked[who.me!.user.id];
        return token ? { token } : null;
      },
      fetchPartial: async (token) => partial({ name: token }),
      forkPartial: async (token) => `copy of ${token}`,
    };
    return network;
  }

  /** What the queue would restore for `me` before the first save. */
  function typed(storage: KeyValueStore, me: Me | null) {
    const queue = createSaveQueue({
      slug: "car",
      storage,
      owner: () => me?.user.id ?? null,
      // Never settles: restoring starts a save that must not end.
      send: () => new Promise<void>(() => {}),
      failed: () => "retry",
      onStatus: () => {},
      schedule: () => () => {},
    });
    return queue.open(null, {}).answers;
  }

  test("nobody gets a Member's answers, link copy or unsaved text, and the Member finds them", async () => {
    const storage = memory();
    const who: { me: Me | null } = { me: ada };
    const network = shared(who);
    await open(storage, network, "theirs");
    rememberPartial(storage, "car", "copy of theirs", ada);
    leftBehind(storage, null, ada);

    for (const me of [null, bo]) {
      who.me = me;
      expect(await open(storage, network)).toMatchObject({ kind: "fresh" });
      expect(typed(storage, me)).toEqual({});
    }
    who.me = ada;
    expect(await open(storage, network)).toMatchObject({ token: "copy of theirs" });
    expect(typed(storage, ada)).toEqual({ name: "Ada" });
  });

  test("answers typed before signing in become the Member's", async () => {
    const storage = memory();
    const who: { me: Me | null } = { me: ada };
    const network = shared(who);
    rememberPartial(storage, "car", "t1", null);
    leftBehind(storage, null);
    expect(await open(storage, network)).toMatchObject({ kind: "resumed", token: "t1" });
    expect(typed(storage, ada)).toEqual({ name: "Ada" });

    who.me = null;
    expect(await open(storage, network)).toMatchObject({ kind: "fresh" });
    expect(typed(storage, null)).toEqual({});
  });

  test("a Member with their own answers leaves the anonymous ones alone", async () => {
    const storage = memory();
    const who: { me: Me | null } = { me: ada };
    const network = shared(who, { ada: "mine" });
    rememberPartial(storage, "car", "t1", null);
    leftBehind(storage, null);
    expect(await open(storage, network)).toMatchObject({ token: "mine" });
    expect(typed(storage, ada)).toEqual({});

    who.me = null;
    expect(await open(storage, network)).toMatchObject({ token: "t1" });
    expect(typed(storage, null)).toEqual({ name: "Ada" });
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
      owner: () => "ada",
      send: async (take) => {
        await onPartial(token!, async (own) => {
          if (own !== state.token) throw new PartialNotFoundError();
          state.answers = merge(state.answers, take());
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

describe("a continue-later link", () => {
  /** Partial responses by token; every fork of "theirs" makes the next copy. */
  function copies(me: Me | null) {
    const saved = new Map<string, LoadedPartial["answers"]>([["theirs", { age: 1 }]]);
    let made = 0;
    const network: PartialNetwork = {
      fetchMe: async () => me,
      resumeMemberPartial: async () => (saved.has("mine") ? { token: "mine" } : null),
      fetchPartial: async (token) => {
        const answers = saved.get(token);
        if (!answers) throw new PartialNotFoundError();
        return partial(answers);
      },
      forkPartial: async (token) => {
        if (token === "mine") return token;
        const copy = `copy${++made}`;
        saved.set(copy, { ...saved.get(token) });
        return copy;
      },
    };
    return { network, saved };
  }

  /** What the page does with an opening. */
  async function visit(storage: KeyValueStore, network: PartialNetwork, link: string | null) {
    const opening = await open(storage, network, link);
    if (opening.kind === "resumed") rememberPartial(storage, "car", opening.token, opening.me);
    return opening;
  }

  test("opened again continues the same copy, and makes a new one once that is gone", async () => {
    const storage = memory();
    const { network, saved } = copies(null);
    await visit(storage, network, "theirs");
    saved.set("copy1", { age: 2 });
    expect(await visit(storage, network, "theirs")).toMatchObject({
      token: "copy1",
      partial: { answers: { age: 2 } },
    });
    saved.delete("copy1");
    expect(await visit(storage, network, "theirs")).toMatchObject({ token: "copy2" });
  });

  test("the browser does not store the link's token", async () => {
    const storage = memory();
    const written: string[] = [];
    const spy: KeyValueStore = {
      ...storage,
      setItem: (k, v) => {
        written.push(k, v);
        storage.setItem(k, v);
      },
    };
    await visit(spy, copies(null).network, "theirs");
    expect(written.join()).not.toContain("theirs");
  });

  test("to a Member's own Partial response makes no copy", async () => {
    const { network, saved } = copies(ada);
    saved.set("mine", { age: 5 });
    expect(await visit(memory(), network, "mine")).toMatchObject({
      kind: "resumed",
      token: "mine",
      brokenLink: false,
    });
    expect(saved.size).toBe(2);
  });

  test("a Member with their own answers stays on the copy until it is gone", async () => {
    const storage = memory();
    const { network, saved } = copies(ada);
    saved.set("mine", { age: 5 });
    await visit(storage, network, "theirs");
    expect(await visit(storage, network, null)).toMatchObject({ token: "copy1" });
    saved.delete("copy1");
    expect(await visit(storage, network, null)).toMatchObject({ token: "mine" });
  });
});
