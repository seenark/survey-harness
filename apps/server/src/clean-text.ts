// Postgres refuses U+0000 and unpaired surrogates in text and jsonb. The `u` flag reads a
// surrogate pair as one code point, so only unpaired halves match.
const BROKEN = /[\0\p{Cs}]/gu;

/**
 * Deepest JSON a request may hold. Walking, serialising and storing a body all recurse, so an
 * unbounded one overflows the stack. A Form at its own nesting limit stays well under this.
 */
const MAX_DEPTH = 256;

/** True when arrays and objects nest deeper than any request needs. */
export function isTooDeep(value: unknown, left = MAX_DEPTH): boolean {
  if (value === null || typeof value !== "object") return false;
  return left === 0 || Object.values(value).some((v) => isTooDeep(v, left - 1));
}

/** Files and buffers are not plain objects, so their contents are never rewritten. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** True when a string or key anywhere in a parsed JSON value holds a broken character. */
export function hasBrokenText(value: unknown): boolean {
  if (typeof value === "string") return value.search(BROKEN) !== -1;
  if (Array.isArray(value)) return value.some(hasBrokenText);
  if (!isPlainObject(value)) return false;
  return Object.entries(value).some(([k, v]) => hasBrokenText(k) || hasBrokenText(v));
}

function rebuild(value: unknown): unknown {
  if (typeof value === "string") return value.replace(BROKEN, "");
  if (Array.isArray(value)) return value.map(rebuild);
  if (!isPlainObject(value)) return value;
  // fromEntries defines own properties, so a "__proto__" key stays data; the last duplicate wins.
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k.replace(BROKEN, ""), rebuild(v)]),
  );
}

/** Parsed JSON without broken characters; the same object when there are none. */
export const cleanText = <T>(value: T): T => (hasBrokenText(value) ? (rebuild(value) as T) : value);
