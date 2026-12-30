import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isPublicRoutableHost } from "@better-auth/core/utils/host";
import { IMAGE_MAX_BYTES, IMAGE_TYPES, type Form } from "@coforms/engine";

export const IMAGE_FETCH_TIMEOUT_MS = 5_000;
export const IMAGE_FILE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/** Prefix kept from when only logos were stored, so existing files stay reachable. */
export const imageKey = (fileId: string) => `logos/${fileId}`;

export type ImageFailure = {
  ok: false;
  kind: "invalid_image";
  message: string;
  /** Set on the refusals an admin upload can meet; the web turns them into Thai. */
  code?: string;
  params?: Record<string, unknown>;
};

export const IMAGE_TOO_LARGE = {
  code: "image_too_large",
  params: { maxMb: IMAGE_MAX_BYTES / (1024 * 1024) },
  message: "Image must be between 1 byte and 5 MB.",
};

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

export function checkImageBytes(
  bytes: Uint8Array,
  rawType: string,
): ImageFailure | { ok: true; type: string } {
  const type = rawType.split(";")[0]!.trim().toLowerCase();
  if (!(IMAGE_TYPES as readonly string[]).includes(type)) {
    return {
      ok: false,
      kind: "invalid_image",
      code: "image_type_unsupported",
      params: { type },
      message: `Image must be a PNG, JPEG or WebP image (got ${type || "unknown type"}). SVG is not accepted.`,
    };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, kind: "invalid_image", ...IMAGE_TOO_LARGE, code: "image_empty" };
  }
  if (bytes.byteLength > IMAGE_MAX_BYTES) {
    return { ok: false, kind: "invalid_image", ...IMAGE_TOO_LARGE };
  }
  if (!matchesType(bytes, type)) {
    return {
      ok: false,
      kind: "invalid_image",
      code: "image_content_invalid",
      params: { type },
      message: `The file content is not a valid ${type} image.`,
    };
  }
  return { ok: true, type };
}

export type ImageFetchOptions = {
  /** Tests only: skips every network restriction so images can be served from localhost. */
  allowPrivateNetwork?: boolean;
  /** Resolves a hostname to all its addresses. Defaults to the system resolver. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
};

/** What image fetches use (set_logo, add_image). Production keeps the guard on; only tests flip it. */
export const imageFetchOptions: ImageFetchOptions = {};

const MAX_REDIRECTS = 3;

const systemResolve = async (hostname: string) =>
  (await lookup(hostname, { all: true })).map((a) => a.address);

/**
 * Downloads an image with a 5 s timeout and a 5 MB cap (enforced while streaming). Only public
 * http(s) hosts on ports 80/443 are reachable; every redirect hop is vetted again and the
 * connection goes to the vetted address (http and https) so DNS cannot change between check and fetch.
 */
export async function fetchImage(
  imageUrl: string,
  options: ImageFetchOptions = imageFetchOptions,
): Promise<ImageFailure | { ok: true; bytes: Uint8Array; type: string }> {
  const fail = (message: string): ImageFailure => ({ ok: false, kind: "invalid_image", message });
  const doFetch = options.fetch ?? fetch;
  const resolve = options.resolve ?? systemResolve;
  const signal = AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS);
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
      const init: Record<string, unknown> = {};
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
        if (addresses.length === 0 || !addresses.every(isPublicRoutableHost)) {
          return fail(
            "imageUrl points to a private, loopback or otherwise non-public address, which is not allowed.",
          );
        }
        // Connect to the vetted address so DNS cannot change between check and fetch. The Host
        // header keeps virtual hosting working; https verifies the cert against the hostname.
        target = new URL(url);
        target.hostname = addresses[0]!.includes(":") ? `[${addresses[0]}]` : addresses[0]!;
        headers.set("host", url.host);
        if (url.protocol === "https:" && isIP(host) === 0) {
          init.tls = { serverName: host };
        }
      }
      res = await doFetch(target, { signal, redirect: "manual", headers, ...init });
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
    if (!(IMAGE_TYPES as readonly string[]).includes(type)) {
      return fail(
        `Image must be a PNG, JPEG or WebP image (got ${type || "unknown type"}). SVG is not accepted.`,
      );
    }
    const declared = Number(res.headers.get("content-length"));
    if (declared > IMAGE_MAX_BYTES) return fail("Image is larger than 5 MB.");
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) return fail("imageUrl returned no content.");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > IMAGE_MAX_BYTES) {
        await reader.cancel();
        return fail("Image is larger than 5 MB.");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.byteLength;
    }
    const checked = checkImageBytes(bytes, type);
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

/** Pixel size read from the image header, or null when the header has no usable size. */
export function imageSize(
  bytes: Uint8Array,
  type: string,
): { width: number; height: number } | null {
  const size = readSize(bytes, type);
  return size && size.width > 0 && size.height > 0 ? size : null;
}

function readSize(bytes: Uint8Array, type: string): { width: number; height: number } | null {
  if (type === "image/png" && bytes.length >= 24) {
    return { width: be32(bytes, 16), height: be32(bytes, 20) };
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
  return null;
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
  return `Low contrast: text colour ${theme.textColor} on background ${theme.background} has a contrast ratio of ${ratio.toFixed(2)}:1 (needs at least 4.5:1 to be readable). Pick a darker text colour on a light background, or a lighter one on a dark background, with an edit_form set_form theme op.`;
}
