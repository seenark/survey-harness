import type { Me } from "./me";
import { PartialExpiredError, PartialNotFoundError, type LoadedPartial } from "./public-api";
import { unsavedKey, type KeyValueStore } from "./save-queue";

export type PartialNetwork = {
  fetchMe: () => Promise<Me | null>;
  resumeMemberPartial: (slug: string, token?: string) => Promise<{ token: string } | null>;
  fetchPartial: (token: string) => Promise<LoadedPartial>;
  forkPartial: (token: string) => Promise<string>;
};

/** How the page of a Form opens. `brokenLink`: the `?resume=` link does not work. */
export type Opening =
  | { kind: "failed" }
  | ({ me: Me | null; brokenLink: boolean } & (
      | { kind: "fresh" }
      | {
          kind: "resumed";
          token: string;
          partial: LoadedPartial;
          /** The Member's earlier token (null: before the first save), whose unsaved changes move to `token`. */
          carryFrom?: string | null;
        }
      | { kind: "gone"; reason: "expired" | "missing"; token: string }
    ));

/*
 * A browser may be shared, so what it holds for a Form is kept per owner: one slot for each Member
 * and one for people who are not signed in. Nobody reads another owner's slot.
 */
const ownerOf = (me: Me | null) => me?.user.id ?? null;
const slot = (me: Me | null) => (me ? `:${me.user.id}` : "");
const tokenKey = (slug: string, me: Me | null) => `coforms:partial:${slug}${slot(me)}`;
/** Which copy came from which continue-later link: hash of the link's token to the copy's token. */
const copiesKey = (slug: string, me: Me | null) => `coforms:partial-copies:${slug}${slot(me)}`;

/**
 * 64-bit FNV-1a. A link's token is 256 random bits, so it cannot be recovered from this; and unlike
 * `crypto.subtle` it works on plain HTTP.
 */
function linkHash(token: string) {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < token.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(token.charCodeAt(i))) * 0x100000001b3n);
  }
  return hash.toString(36);
}

function linkCopies(storage: KeyValueStore, slug: string, me: Me | null): Record<string, string> {
  try {
    return JSON.parse(storage.getItem(copiesKey(slug, me)) ?? "{}");
  } catch {
    return {};
  }
}

/** Null when the server answers 404 or 410 for the token; any other failure throws. */
const loadIfThere = (network: PartialNetwork, token: string) =>
  network.fetchPartial(token).catch((error: unknown) => {
    if (error instanceof PartialNotFoundError || error instanceof PartialExpiredError) return null;
    throw error;
  });

export function rememberPartial(
  storage: KeyValueStore,
  slug: string,
  token: string,
  me: Me | null,
) {
  storage.setItem(tokenKey(slug, me), token);
}

export function forgetPartial(storage: KeyValueStore, slug: string, me: Me | null) {
  storage.removeItem(tokenKey(slug, me));
}

/**
 * Whoever typed without signing in and then signs in keeps those answers: the anonymous slot
 * becomes the Member's. It stays where it is when the Member already has answers of their own, here
 * or on the server; then the token the server handed out for those is returned.
 */
async function adoptAnonymous(
  storage: KeyValueStore,
  network: PartialNetwork,
  slug: string,
  me: Me,
): Promise<string | undefined> {
  const typed = unsavedKey(slug, null, null);
  const ownTyped = unsavedKey(slug, null, ownerOf(me));
  if (storage.getItem(tokenKey(slug, me)) !== null || storage.getItem(ownTyped) !== null) return;
  const token = storage.getItem(tokenKey(slug, null));
  if (token === null && storage.getItem(typed) === null) return;
  const mine = await network.resumeMemberPartial(slug, token ?? undefined);
  if (mine && mine.token !== token) return mine.token;
  const copies = { ...linkCopies(storage, slug, null), ...linkCopies(storage, slug, me) };
  storage.removeItem(copiesKey(slug, null));
  storage.setItem(copiesKey(slug, me), JSON.stringify(copies));
  for (const [from, to] of [
    [tokenKey(slug, null), tokenKey(slug, me)],
    [typed, ownTyped],
  ] as const) {
    const value = storage.getItem(from);
    if (value === null) continue;
    // Removed first: a nearly full storage may not hold both.
    storage.removeItem(from);
    storage.setItem(to, value);
  }
}

/**
 * Decides what opens: the copy of the link's answers (the same one on every opening), the Member's
 * own Partial response or that of whoever is not signed in, or a fresh Form. The stored token is
 * removed only when it answered 404 or 410 itself.
 */
export async function openForm(options: {
  slug: string;
  /** The token of a `?resume=` link. */
  link: string | null;
  storage: KeyValueStore;
  network: PartialNetwork;
}): Promise<Opening> {
  const { slug, link, storage, network } = options;
  try {
    const me = await network.fetchMe();
    const issued = me ? await adoptAnonymous(storage, network, slug, me) : undefined;
    const stored = storage.getItem(tokenKey(slug, me));
    let brokenLink = false;
    /** The link of the signed-in Member's own Partial response, which needs no copy. */
    let own: string | null = null;
    // A token from a link this browser did not create is someone else's: continue on a copy, so the
    // link's owner cannot read or overwrite what is typed here.
    if (link !== null && link !== stored) {
      const copies = linkCopies(storage, slug, me);
      const hash = linkHash(link);
      const known = copies[hash];
      const kept = known ? await loadIfThere(network, known) : null;
      if (known && kept) {
        return { kind: "resumed", me, brokenLink, token: known, partial: kept };
      }
      const copy = await network.forkPartial(link).catch((error: unknown) => {
        if (error instanceof PartialNotFoundError || error instanceof PartialExpiredError) {
          return null;
        }
        throw error;
      });
      if (copy === link) {
        own = link;
      } else if (copy) {
        // Remembered before loading, so trying again does not make a second copy.
        storage.setItem(copiesKey(slug, me), JSON.stringify({ ...copies, [hash]: copy }));
        const partial = await network.fetchPartial(copy);
        return { kind: "resumed", me, brokenLink, token: copy, partial };
      } else {
        brokenLink = true;
      }
    }

    // A Member may have their own Partial response beside a copy: this browser stays on the copy
    // while it exists, or the next opening would hide what was typed on it.
    const onCopy = stored !== null && Object.values(linkCopies(storage, slug, me)).includes(stored);
    const stay = !own && me && onCopy ? await loadIfThere(network, stored) : null;
    const mine =
      me && !stay ? await network.resumeMemberPartial(slug, own ?? stored ?? issued) : null;
    const token = mine?.token ?? own ?? stored;
    if (!token) return { kind: "fresh", me, brokenLink };
    let partial: LoadedPartial;
    try {
      partial = stay ?? (await network.fetchPartial(token));
    } catch (error) {
      const expired = error instanceof PartialExpiredError;
      // A token the server has just handed out is not this browser's to drop.
      if (mine || !(expired || error instanceof PartialNotFoundError)) throw error;
      forgetPartial(storage, slug, me);
      return { kind: "gone", me, brokenLink, reason: expired ? "expired" : "missing", token };
    }
    // A copy's changes stay with the copy when the Member opens their own link.
    const carry = mine && token !== stored && !(own && onCopy);
    return {
      kind: "resumed",
      me,
      brokenLink,
      token,
      partial,
      ...(carry ? { carryFrom: stored } : {}),
    };
  } catch {
    return { kind: "failed" };
  }
}

/**
 * Runs an operation on the Partial response. A 404 may only mean another device took a new token:
 * a Member's is then resumed, and the operation runs once more. It throws `PartialNotFoundError`
 * only when the Partial response itself is gone.
 */
export function partialFollower(options: {
  slug: string;
  network: PartialNetwork;
  current: () => string | null;
  member: () => Me | null;
  /** The Partial response answers to `to` now; `partial` is what the server holds. */
  moved: (from: string, to: string, partial: LoadedPartial) => void;
}) {
  const { slug, network, current, member, moved } = options;
  let following: Promise<void> | null = null;

  async function follow(from: string) {
    try {
      // A token that still loads was not replaced: the 404 was about a file.
      await network.fetchPartial(from);
    } catch (error) {
      const me = member();
      if (!me || !(error instanceof PartialNotFoundError)) throw error;
      if ((await network.fetchMe())?.user.id !== me.user.id) {
        throw new Error("No longer signed in as this Member.");
      }
      const mine = await network.resumeMemberPartial(slug, from);
      if (!mine) throw error;
      const partial = await network.fetchPartial(mine.token).catch((failure: unknown) => {
        throw new Error("Could not load the saved answers.", { cause: failure });
      });
      if (current() === from) moved(from, mine.token, partial);
    }
  }

  return async function onPartial<T>(own: string, run: (token: string) => Promise<T>): Promise<T> {
    try {
      return await run(own);
    } catch (error) {
      if (!(error instanceof PartialNotFoundError)) throw error;
      if (current() === own) {
        following ??= follow(own).finally(() => (following = null));
        await following;
      }
      try {
        return await run(current() ?? own);
      } catch (again) {
        if (!(again instanceof PartialNotFoundError)) throw again;
        throw new Error("Not found after resuming.", { cause: again });
      }
    }
  };
}
