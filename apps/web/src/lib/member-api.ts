import type { Answers, Form } from "@coforms/engine";

export type MemberResponseItem = {
  id: string;
  slug: string;
  formTitle: string;
  logoUrl: string | null;
  versionNumber: number;
  submittedAt: string;
};
export type MemberPartialItem = Omit<MemberResponseItem, "submittedAt" | "id"> & {
  id: string;
  updatedAt: string;
};
export type MemberResponse = MemberResponseItem & {
  document: Form;
  answers: Answers;
  files: { fileId: string; questionId: string; filename: string; size: number; url: string }[];
};

export class MemberNotFoundError extends Error {}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (res.status === 404) throw new MemberNotFoundError(`${path} not found`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json();
}

export const fetchMemberResponses = (offset: number, limit = 20) =>
  getJson<{ total: number; items: MemberResponseItem[] }>(
    `/api/me/responses?offset=${offset}&limit=${limit}`,
  );
export const fetchMemberPartials = () => getJson<MemberPartialItem[]>("/api/me/partials");
export const fetchMemberResponse = (id: string) =>
  getJson<MemberResponse>(`/api/me/responses/${encodeURIComponent(id)}`);

/** Links the Response behind a claim token to the signed-in Member; false when the token is refused. */
export async function claimResponse(token: string): Promise<boolean> {
  const res = await fetch("/api/me/responses/claim", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Could not keep the copy (${res.status})`);
  return true;
}

/** Resumes the Member's unsent Form on this device; null when they have none. */
export async function resumeMemberPartial(slug: string, token?: string) {
  const res = await fetch(`/api/me/forms/${encodeURIComponent(slug)}/resume`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(token ? { token } : {}),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not resume (${res.status})`);
  return (await res.json()) as { token: string };
}

const CLAIM_PREFIX = "coforms:claim:";
export const claimKey = (slug: string) => `${CLAIM_PREFIX}${slug}`;
type StoredClaim = { token: string; expiresAt: string };

/** Remembers the claim token of a Response just submitted from this browser. */
export const storeClaim = (slug: string, token: string, expiresAt: string) =>
  localStorage.setItem(claimKey(slug), JSON.stringify({ token, expiresAt } satisfies StoredClaim));

function readClaim(key: string): StoredClaim | null {
  try {
    const claim = JSON.parse(localStorage.getItem(key) ?? "null") as StoredClaim | null;
    return claim && new Date(claim.expiresAt).getTime() > Date.now() ? claim : null;
  } catch {
    return null;
  }
}

export const storedClaim = (slug: string) => readClaim(claimKey(slug));
export const forgetClaim = (slug: string) => localStorage.removeItem(claimKey(slug));

/** Unexpired claim tokens kept by this browser, one per Form. */
export function storedClaims(): { slug: string; token: string }[] {
  const out: { slug: string; token: string }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(CLAIM_PREFIX)) continue;
    const claim = readClaim(key);
    if (claim) out.push({ slug: key.slice(CLAIM_PREFIX.length), token: claim.token });
  }
  return out;
}
