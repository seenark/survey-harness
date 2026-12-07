export type Me = {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { id: string; name: string };
};

/** Fetches the signed-in user and workspace; null when signed out. */
export async function fetchMe(): Promise<Me | null> {
  const res = await fetch("/api/me", { credentials: "same-origin" });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /api/me failed: ${res.status}`);
  return res.json();
}
