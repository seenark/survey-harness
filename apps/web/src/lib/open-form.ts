import type { Me } from "./me";
import { PartialExpiredError, PartialNotFoundError, type LoadedPartial } from "./public-api";
import type { KeyValueStore } from "./save-queue";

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

const tokenKey = (slug: string) => `coforms:partial:${slug}`;
/** Which copy came from which continue-later link: hash of the link's token to the copy's token. */
const copiesKey = (slug: string) => `coforms:partial-copies:${slug}`;
/** The Member whose token and unsaved changes this browser holds; absent for anyone else. */
const memberKey = (slug: string) => `coforms:partial-member:${slug}`;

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

function linkCopies(storage: KeyValueStore, slug: string): Record<string, string> {
  try {
    return JSON.parse(storage.getItem(copiesKey(slug)) ?? "{}");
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

export function rememberMember(storage: KeyValueStore, slug: string, me: Me | null) {
  if (me) storage.setItem(memberKey(slug), me.user.id);
  else storage.removeItem(memberKey(slug));
}

export function rememberPartial(
  storage: KeyValueStore,
  slug: string,
  token: string,
  me: Me | null,
) {
  storage.setItem(tokenKey(slug), token);
  rememberMember(storage, slug, me);
}

export function forgetPartial(storage: KeyValueStore, slug: string) {
  storage.removeItem(tokenKey(slug));
  storage.removeItem(memberKey(slug));
}

/**
 * Decides what opens: the copy of the link's answers (the same one on every opening), the Member's
 * or this browser's own Partial response, or a fresh Form. The stored token is removed only when it
 * answered 404 or 410 itself.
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
    const stored = storage.getItem(tokenKey(slug));
    let brokenLink = false;
    /** The link of the signed-in Member's own Partial response, which needs no copy. */
    let own: string | null = null;
    // A token from a link this browser did not create is someone else's: continue on a copy, so the
    // link's owner cannot read or overwrite what is typed here.
    if (link !== null && link !== stored) {
      const copies = linkCopies(storage, slug);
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
        storage.setItem(copiesKey(slug), JSON.stringify({ ...copies, [hash]: copy }));
        const partial = await network.fetchPartial(copy);
        return { kind: "resumed", me, brokenLink, token: copy, partial };
      } else {
        brokenLink = true;
      }
    }

    // A Member may have their own Partial response beside a copy: this browser stays on the copy
    // while it exists, or the next opening would hide what was typed on it.
    const onCopy = stored !== null && Object.values(linkCopies(storage, slug)).includes(stored);
    const owner = storage.getItem(memberKey(slug));
    const stay =
      !own && me && onCopy && (owner === null || owner === me.user.id)
        ? await loadIfThere(network, stored)
        : null;
    const mine =
      me && !stay ? await network.resumeMemberPartial(slug, own ?? stored ?? undefined) : null;
    const token = mine?.token ?? own ?? stored;
    if (!token) return { kind: "fresh", me, brokenLink };
    let partial: LoadedPartial;
    try {
      partial = stay ?? (await network.fetchPartial(token));
    } catch (error) {
      const expired = error instanceof PartialExpiredError;
      // A token the server has just handed out is not this browser's to drop.
      if (mine || !(expired || error instanceof PartialNotFoundError)) throw error;
      forgetPartial(storage, slug);
      return { kind: "gone", me, brokenLink, reason: expired ? "expired" : "missing", token };
    }
    // Another person's changes on a shared browser must not land on this Member's answers, and a
    // copy's changes stay with the copy when the Member opens their own link.
    const carry = mine && token !== stored && !(own && onCopy) && owner === me?.user.id;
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
