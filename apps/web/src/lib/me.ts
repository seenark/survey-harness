export type Me = {
  user: { id: string; name: string; email: string; image: string | null };
  /** Null for a Member whose account may not build Forms. */
  workspace: { id: string; name: string } | null;
};

/** Fetches the signed-in user and workspace (null workspace for a Member); null when signed out. */
export async function fetchMe(): Promise<Me | null> {
  const res = await fetch("/api/me", { credentials: "same-origin" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api/me failed: ${res.status}`);
  return res.json();
}
