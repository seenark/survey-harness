import { lookup } from "node:dns/promises";
import type { Form, FormImage } from "@coforms/engine";
import type { Database } from "@coforms/db";

import type { Storage } from "../storage";
import { applyDraftOperations, type Actor } from "./forms";

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_FETCH_TIMEOUT_MS = 5_000;
/** No SVG: it can carry scripts. */
export const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const LOGO_ID = /^[A-Za-z0-9_-]{6,64}$/;

export const logoKey = (fileId: string) => `logos/${fileId}`;

export type LogoFailure = { ok: false; kind: "invalid_logo"; message: string };

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((b, i) => bytes[offset + i] === b);

/** Checks the bytes really are the image type claimed (not an HTML page served as image/png). */
function matchesType(bytes: Uint8Array, type: string): boolean {
  if (type === "image/png")
    return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === "image/jpeg") return startsWith(bytes, [0xff, 0xd8, 0xff]);
  // RIFF....WEBP
  return (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  );
}

export function checkLogoBytes(
  bytes: Uint8Array,
  rawType: string,
): LogoFailure | { ok: true; type: string } {
  const type = rawType.split(";")[0]!.trim().toLowerCase();
  if (!(LOGO_TYPES as readonly string[]).includes(type)) {
    return {
      ok: false,
      kind: "invalid_logo",
      message: `Logo must be a PNG, JPEG or WebP image (got ${type || "unknown type"}). SVG is not accepted.`,
    };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > LOGO_MAX_BYTES) {
    return { ok: false, kind: "invalid_logo", message: "Logo must be between 1 byte and 2 MB." };
  }
  if (!matchesType(bytes, type)) {
    return {
      ok: false,
      kind: "invalid_logo",
      message: `The file content is not a valid ${type} image.`,
    };
  }
  return { ok: true, type };
}

/** Parses a textual IPv4 or IPv6 address into 16 bytes (IPv4 as ::ffff:a.b.c.d); null if neither. */
function ipBytes(address: string): Uint8Array | null {
  const out = new Uint8Array(16);
  const v4 = (text: string, at: number) => {
    const parts = text.split(".");
    if (parts.length !== 4) return false;
    for (const [i, part] of parts.entries()) {
      if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return false;
      out[at + i] = Number(part);
    }
    return true;
  };
  if (!address.includes(":")) {
    out[10] = 0xff;
    out[11] = 0xff;
    return v4(address, 12) ? out : null;
  }
  const noZone = address.split("%")[0]!;
  const halves = noZone.split("::");
  if (halves.length > 2) return null;
  const groups = (text: string) => (text === "" ? [] : text.split(":"));
  const head = groups(halves[0]!);
  const tail = halves.length === 2 ? groups(halves[1]!) : [];
  const words: number[] = [];
  const push = (list: string[], sink: number[]) => {
    for (const [i, g] of list.entries()) {
      if (i === list.length - 1 && g.includes(".")) {
        const tmp = new Uint8Array(16);
        const parts = g.split(".").map(Number);
        if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
          return false;
        tmp.set(parts, 0);
        sink.push((tmp[0]! << 8) | tmp[1]!, (tmp[2]! << 8) | tmp[3]!);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return false;
        sink.push(parseInt(g, 16));
      }
    }
    return true;
  };
  const headWords: number[] = [];
  const tailWords: number[] = [];
  if (!push(head, headWords) || !push(tail, tailWords)) return null;
  if (halves.length === 1) {
    if (headWords.length !== 8) return null;
    words.push(...headWords);
  } else {
    const fill = 8 - headWords.length - tailWords.length;
    if (fill < 1) return null;
    words.push(...headWords, ...Array.from({ length: fill }, () => 0), ...tailWords);
  }
  for (const [i, w] of words.entries()) {
    out[i * 2] = w >> 8;
    out[i * 2 + 1] = w & 0xff;
  }
  return out;
}

/** True for addresses a logo fetch must never reach: loopback, private, link-local, CGNAT, etc. */
export function isForbiddenAddress(address: string): boolean {
  const b = ipBytes(address);
  if (!b) return true;
  const first10Zero = b.subarray(0, 10).every((x) => x === 0);
  const mapped = first10Zero && b[10] === 0xff && b[11] === 0xff;
  if (mapped) {
    const [a, c] = [b[12]!, b[13]!];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && c >= 64 && c <= 127) ||
      (a === 169 && c === 254) ||
      (a === 172 && c >= 16 && c <= 31) ||
      (a === 192 && c === 168) ||
      a >= 224 // multicast, reserved, broadcast
    );
  }
  // :: and ::1, and the deprecated IPv4-compatible ::a.b.c.d
  if (b.subarray(0, 12).every((x) => x === 0)) return true;
  // NAT64 64:ff9b::/96 can reach IPv4 private space
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true;
  if ((b[0]! & 0xfe) === 0xfc) return true; // fc00::/7 unique-local
  if (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80) return true; // fe80::/10 link-local
  if (b[0] === 0xff) return true; // multicast
  return false;
}

export type LogoFetchOptions = {
  /** Tests only: skips every network restriction so images can be served from localhost. */
  allowPrivateNetwork?: boolean;
  /** Resolves a hostname to all its addresses. Defaults to the system resolver. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
};

/** What the set_logo tool uses. Production keeps the guard on; only tests flip it. */
export const logoFetchOptions: LogoFetchOptions = {};

const MAX_REDIRECTS = 3;

const systemResolve = async (hostname: string) =>
  (await lookup(hostname, { all: true })).map((a) => a.address);

/**
 * Downloads an image with a 5 s timeout and a 2 MB cap (enforced while streaming). Only public
 * http(s) hosts on ports 80/443 are reachable; every redirect hop is vetted again and the
 * connection goes to the vetted address (http) so DNS cannot change between check and fetch.
 */
export async function fetchLogo(
  imageUrl: string,
  options: LogoFetchOptions = logoFetchOptions,
): Promise<LogoFailure | { ok: true; bytes: Uint8Array; type: string }> {
  const fail = (message: string): LogoFailure => ({ ok: false, kind: "invalid_logo", message });
  const doFetch = options.fetch ?? fetch;
  const resolve = options.resolve ?? systemResolve;
  const signal = AbortSignal.timeout(LOGO_FETCH_TIMEOUT_MS);
  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    return fail("imageUrl is not a valid URL.");
  }
  try {
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== "http:" && url.protocol !== "https:")
        return fail("imageUrl must be http(s).");
      let target = url;
      const headers = new Headers();
      if (!options.allowPrivateNetwork) {
        if (url.port !== "" && url.port !== "80" && url.port !== "443")
          return fail("imageUrl must use port 80 or 443.");
        const host = url.hostname.replace(/^\[|\]$/g, "");
        let addresses: string[];
        try {
          addresses = await resolve(host);
        } catch {
          return fail("Could not resolve the imageUrl host.");
        }
        if (addresses.length === 0 || addresses.some(isForbiddenAddress)) {
          return fail(
            "imageUrl points to a private, loopback or otherwise non-public address, which is not allowed.",
          );
        }
        if (url.protocol === "http:") {
          // Connect to the vetted address; the Host header keeps virtual hosting working.
          target = new URL(url);
          target.hostname = addresses[0]!.includes(":") ? `[${addresses[0]}]` : addresses[0]!;
          headers.set("host", url.host);
        }
      }
      res = await doFetch(target, { signal, redirect: "manual", headers });
      if (res.status < 300 || res.status >= 400) break;
      const location = res.headers.get("location");
      await res.body?.cancel();
      if (!location) return fail(`Fetching imageUrl failed with HTTP ${res.status}.`);
      if (hop === MAX_REDIRECTS) return fail("imageUrl redirected too many times.");
      try {
        url = new URL(location, url);
      } catch {
        return fail("imageUrl redirected to an invalid URL.");
      }
    }
    if (!res) return fail("Could not fetch imageUrl.");
    if (!res.ok) return fail(`Fetching imageUrl failed with HTTP ${res.status}.`);
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!(LOGO_TYPES as readonly string[]).includes(type)) {
      return fail(
        `Logo must be a PNG, JPEG or WebP image (got ${type || "unknown type"}). SVG is not accepted.`,
      );
    }
    const declared = Number(res.headers.get("content-length"));
    if (declared > LOGO_MAX_BYTES) return fail("Logo is larger than 2 MB.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) return fail("imageUrl returned no content.");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > LOGO_MAX_BYTES) {
        await reader.cancel();
        return fail("Logo is larger than 2 MB.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.byteLength;
    }
    const checked = checkLogoBytes(bytes, type);
    return checked.ok ? { ok: true, bytes, type } : checked;
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return fail(
      timedOut ? "Fetching imageUrl timed out after 5 seconds." : "Could not fetch imageUrl.",
    );
  }
}

const be32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16);

/**
 * Pixel size read from the image header. shortcut: bytes with no readable size report 1x1,
 * so a truncated file is still stored; replace when the image library validates uploads.
 */
export function imageSize(bytes: Uint8Array, type: string): { width: number; height: number } {
  const unknown = { width: 1, height: 1 };
  if (type === "image/png" && bytes.length >= 24) {
    return { width: be32(bytes, 16) || 1, height: be32(bytes, 20) || 1 };
  }
  if (type === "image/webp" && bytes.length >= 30) {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16));
    if (chunk === "VP8X") return { width: le24(bytes, 24) + 1, height: le24(bytes, 27) + 1 };
    if (chunk === "VP8 ") {
      return {
        width: (bytes[26]! | (bytes[27]! << 8)) & 0x3fff,
        height: (bytes[28]! | (bytes[29]! << 8)) & 0x3fff,
      };
    }
    if (chunk === "VP8L") {
      const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  if (type === "image/jpeg") {
    for (let at = 2; at + 9 < bytes.length;) {
      if (bytes[at] !== 0xff) break;
      const marker = bytes[at + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return {
          height: (bytes[at + 5]! << 8) | bytes[at + 6]!,
          width: (bytes[at + 7]! << 8) | bytes[at + 8]!,
        };
      }
      at += 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    }
  }
  return unknown;
}

/**
 * Stores a validated logo image under a random id, adds it to the Form's image library
 * (`img_<short>`) and points the logo at it, all in one Revision.
 */
export async function storeLogo(
  db: Database,
  storage: Storage,
  input: {
    workspaceId: string;
    formId: string;
    bytes: Uint8Array;
    type: string;
    actor: Actor;
  },
) {
  const owned = await db.form.findFirst({
    where: { id: input.formId, workspaceId: input.workspaceId },
    select: { id: true },
  });
  if (!owned) return { ok: false, kind: "not_found" } as const;
  const fileId = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
  await storage.write(logoKey(fileId), input.bytes, input.type);
  const image: FormImage = {
    id: `img_${Buffer.from(crypto.getRandomValues(new Uint8Array(6))).toString("hex")}`,
    fileId,
    ...imageSize(input.bytes, input.type),
  };
  const applied = await applyDraftOperations(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    ops: [{ type: "set_form", logo: { image: image.id } }],
    images: [image],
    actor: input.actor,
  });
  if (!applied.ok) await storage.delete(logoKey(fileId)).catch(() => {});
  return applied;
}

function luminance(hex: string): number {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const channel = (i: number) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A readable warning when the Form's text colour is hard to read on its background, else null. */
export function contrastWarning(document: Form): string | null {
  const theme = document.theme;
  if (!theme) return null;
  const ratio = contrastRatio(theme.textColor, theme.background);
  if (ratio >= 4.5) return null;
  return `Low contrast: text colour ${theme.textColor} on background ${theme.background} has a contrast ratio of ${ratio.toFixed(2)}:1 (needs at least 4.5:1 to be readable). Pick a darker text colour on a light background, or a lighter one on a dark background, with set_theme.`;
}
