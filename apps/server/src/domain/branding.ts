import type { Form } from "@survey-harness/engine";
import type { Database } from "@survey-harness/db";

import type { Storage } from "../storage";
import { applyDraftOperation, type Actor } from "./forms";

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

/** Downloads an image with a 5 s timeout and a 2 MB cap (enforced while streaming). */
export async function fetchLogo(
  imageUrl: string,
): Promise<LogoFailure | { ok: true; bytes: Uint8Array; type: string }> {
  const fail = (message: string): LogoFailure => ({ ok: false, kind: "invalid_logo", message });
  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    return fail("imageUrl is not a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return fail("imageUrl must be http(s).");
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(LOGO_FETCH_TIMEOUT_MS) });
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

/** Stores a validated logo image under a random id and sets it on the Draft. */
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
  const applied = await applyDraftOperation(db, {
    workspaceId: input.workspaceId,
    formId: input.formId,
    op: { type: "set_logo", fileId },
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
