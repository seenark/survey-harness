import type { AnswerValue, Answers } from "@coforms/engine";

/** Changes no successful save has carried yet. `null` marks a cleared answer (JSON drops undefined). */
export type Unsaved = { answers: Record<string, AnswerValue | null>; sectionId?: string };

/** "saved" only when nothing waits or is in flight. */
export type SaveStatus = "idle" | "saving" | "saved" | "retrying" | "too_large" | "failed";

/** What a refused save means: try later, wait for a shorter answer, give up for now, or stop for good. */
export type SaveFailure = "retry" | "too_large" | "refused" | "gone";

export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Where unsaved changes are kept: under the token, or before the first save under the owner (a
 * Member's id, null when not signed in). A token never contains `~`.
 */
export const unsavedKey = (slug: string, token: string | null, owner: string | null) =>
  `coforms:unsaved:${slug}:${token ?? (owner ? `~${owner}` : "")}`;

export const SAVE_DELAY_MS = 800;
export const MAX_RETRY_DELAY_MS = 30_000;

/** Browser storage that never throws: private modes and a full quota must not stop saving. */
export function safeStorage(open: () => KeyValueStore): KeyValueStore {
  const attempt = <T>(action: (store: KeyValueStore) => T): T | null => {
    try {
      return action(open());
    } catch {
      return null;
    }
  };
  return {
    getItem: (key) => attempt((s) => s.getItem(key)),
    setItem: (key, value) =>
      void attempt((s) => {
        try {
          s.setItem(key, value);
        } catch {
          // An older copy must not outlive the newer one that did not fit.
          s.removeItem(key);
        }
      }),
    removeItem: (key) => void attempt((s) => s.removeItem(key)),
  };
}

const schedule = (run: () => void, ms: number) => {
  const handle = setTimeout(run, ms);
  return () => clearTimeout(handle);
};

const nothing = (): Unsaved => ({ answers: {} });
const ignore = () => {};

/**
 * Saves a respondent's answers one request at a time and keeps what is not saved yet in `storage`,
 * under {@link unsavedKey}.
 */
export function createSaveQueue(options: {
  slug: string;
  storage: KeyValueStore;
  owner: () => string | null;
  /**
   * Saves what `take` returns, read at the moment of the request; a first save creates the token
   * and calls `bind` before that.
   */
  send: (take: () => Unsaved["answers"], sectionId: string | undefined) => Promise<void>;
  failed: (error: unknown) => SaveFailure;
  onStatus: (status: SaveStatus) => void;
  /** Starts a timer and returns its cancel. */
  schedule?: (run: () => void, ms: number) => () => void;
}) {
  const { slug, storage, owner, send: save, failed, onStatus } = options;
  const after = options.schedule ?? schedule;

  let token: string | null = null;
  let answers: Answers = {};
  let section: string | undefined;
  let unsaved = nothing();
  let status: SaveStatus = "idle";
  let failures = 0;
  let cancel: (() => void) | null = null;
  let flight: Promise<void> | null = null;
  /** Bumped by `clear`, so a save that was in flight then changes nothing afterwards. */
  let generation = 0;
  let held = false;
  let gone = false;

  const key = (of: string | null) => unsavedKey(slug, of, owner());

  function read(of: string | null): Unsaved {
    try {
      const stored = JSON.parse(storage.getItem(key(of)) ?? "null") as Unsaved | null;
      return stored && typeof stored.answers === "object" && stored.answers ? stored : nothing();
    } catch {
      return nothing();
    }
  }

  function persist() {
    if (Object.keys(unsaved.answers).length === 0 && unsaved.sectionId === undefined) {
      storage.removeItem(key(token));
    } else storage.setItem(key(token), JSON.stringify(unsaved));
  }

  // A Section alone does not start a Partial response: it is saved with the first answer.
  const pending = () =>
    Object.keys(unsaved.answers).length > 0 || (token !== null && unsaved.sectionId !== undefined);

  function report(next: SaveStatus) {
    status = next;
    onStatus(next);
  }

  function stop() {
    cancel?.();
    cancel = null;
  }

  function wait(ms: number) {
    stop();
    cancel = after(() => {
      cancel = null;
      now();
    }, ms);
  }

  function lay(base: Answers): Answers {
    const next = { ...base };
    for (const [id, value] of Object.entries(unsaved.answers)) {
      if (value === null) delete next[id];
      else next[id] = value;
    }
    return next;
  }

  function changed() {
    persist();
    if (status === "saved") report("idle");
    // A waiting retry keeps its own, longer delay.
    if (pending() && !(failures > 0 && cancel)) wait(SAVE_DELAY_MS);
  }

  async function attempt() {
    const mine = generation;
    stop();
    let sent: Unsaved["answers"] = {};
    const sentSection = section;
    const attempted = answers;
    if (failures === 0) report("saving");
    try {
      await save(() => (sent = { ...unsaved.answers }), sentSection);
    } catch (error) {
      if (mine !== generation) throw error;
      const failure = failed(error);
      // `failed` may have cleared the queue.
      if (mine !== generation) throw error;
      if (failure === "retry") {
        report("retrying");
        wait(Math.min(1000 * 2 ** failures++, MAX_RETRY_DELAY_MS));
      } else {
        failures = 0;
        gone = failure === "gone";
        // A change made during this save may be what fixes a refusal.
        if (!gone && answers !== attempted) wait(SAVE_DELAY_MS);
        else stop();
        report(failure === "too_large" ? "too_large" : failure === "refused" ? "failed" : "idle");
      }
      throw error;
    }
    if (mine !== generation) return;
    failures = 0;
    // Drop only what this save carried: a newer value typed meanwhile stays.
    for (const [id, value] of Object.entries(sent)) {
      if (unsaved.answers[id] === value) delete unsaved.answers[id];
    }
    if (unsaved.sectionId === sentSection) delete unsaved.sectionId;
    persist();
    report(pending() ? "idle" : "saved");
  }

  function send(): Promise<void> {
    if (held || gone) return Promise.reject(new Error("Saving is stopped."));
    if (flight) return flight;
    const mine = generation;
    flight = attempt().then(
      () => {
        if (mine !== generation) return;
        flight = null;
        // Changes made during this save whose delay already ran out go now.
        if (pending() && !cancel) now();
      },
      (error: unknown) => {
        if (mine === generation) flight = null;
        throw error;
      },
    );
    return flight;
  }

  /** Saves what waits without the delay: online again, or the page is being left. */
  function now() {
    // A failure has been handled by `failed` and the status.
    if (pending()) void send().catch(ignore);
  }

  return {
    now,
    stop,
    /** Lays the unsaved changes of `of` over the saved answers, and saves them. */
    open(of: string | null, base: Answers, sectionId?: string) {
      const stored = read(of);
      const own = of === token ? unsaved : nothing();
      token = of;
      unsaved = { ...stored, ...own, answers: { ...stored.answers, ...own.answers } };
      answers = lay(base);
      section = unsaved.sectionId ?? sectionId;
      gone = false;
      now();
      return {
        answers,
        sectionId: section,
        restored: Object.keys(unsaved.answers).length > 0,
      };
    },
    change(next: Answers) {
      for (const id of new Set([...Object.keys(answers), ...Object.keys(next)])) {
        if (answers[id] !== next[id]) unsaved.answers[id] = next[id] ?? null;
      }
      answers = next;
      changed();
    },
    move(sectionId: string) {
      if (sectionId === section) return;
      section = sectionId;
      unsaved.sectionId = sectionId;
      changed();
    },
    /**
     * `next` is the token that holds these answers now: the changes waiting under `from` move to it
     * and are laid over `base`. Returns the answers to show.
     */
    bind(next: string, base: Answers = answers, from: string | null = token) {
      if (next === from) return answers;
      const stored = read(from);
      const own = from === token ? unsaved : nothing();
      unsaved = { ...stored, ...own, answers: { ...stored.answers, ...own.answers } };
      // The first token holds nothing of what the page opened with (prefills): that is saved too.
      if (from === null) {
        for (const [id, value] of Object.entries(answers)) {
          if (value !== undefined && !(id in base) && !(id in unsaved.answers)) {
            unsaved.answers[id] = value;
          }
        }
      }
      storage.removeItem(key(from));
      token = next;
      persist();
      answers = lay(base);
      return answers;
    },
    /** Resolves once every change is saved (saving at least once); rejects when a save fails. */
    async flush() {
      await flight?.catch(ignore);
      do await send();
      while (pending());
    },
    /** While submitting or discarding: changes are kept but not sent. */
    hold() {
      held = true;
      stop();
    },
    release() {
      held = false;
      now();
    },
    /** Forgets the Partial response: it was submitted, discarded or has expired. */
    clear(of: string | null = token) {
      generation++;
      stop();
      storage.removeItem(key(of));
      token = null;
      answers = {};
      section = undefined;
      unsaved = nothing();
      failures = 0;
      flight = null;
      held = false;
      gone = false;
      report("idle");
    },
  };
}
