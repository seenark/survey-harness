import { Button } from "@coforms/ui/components/button";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { EmptyState, InlineError, SkeletonRows } from "@/components/states";
import { formatWhen } from "@/lib/format";
import {
  claimResponse,
  fetchMemberPartials,
  fetchMemberResponses,
  forgetClaim,
  storedClaims,
  type MemberPartialItem,
  type MemberResponseItem,
} from "@/lib/member-api";

export const Route = createFileRoute("/_member/me/responses/")({
  component: MyResponsesPage,
});

const PAGE = 20;

function Logo({ url }: { url: string | null }) {
  return url ? (
    <img src={url} alt="" className="size-9 shrink-0 rounded-md object-contain" />
  ) : (
    <span aria-hidden className="size-9 shrink-0 rounded-md bg-muted" />
  );
}

function MyResponsesPage() {
  const [items, setItems] = useState<MemberResponseItem[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [partials, setPartials] = useState<MemberPartialItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [claims, setClaims] = useState<{ slug: string; token: string }[]>([]);
  const [keeping, setKeeping] = useState(false);
  const loading = useRef(false);

  const loadMore = useCallback(async (from: number) => {
    if (loading.current) return;
    loading.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchMemberResponses(from, PAGE);
      setItems((prev) => (from === 0 ? page.items : [...prev, ...page.items]));
      setTotal(page.total);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      setLoadingMore(false);
    }
  }, []);

  const reload = useCallback(() => {
    setClaims(storedClaims());
    void loadMore(0);
    fetchMemberPartials()
      .then(setPartials)
      .catch(() => setFailed(true));
  }, [loadMore]);
  useEffect(reload, [reload]);

  // Load the next page when the end of the list scrolls into view.
  const sentinel = useRef<HTMLDivElement>(null);
  const hasMore = total !== null && items.length < total;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || failed) return;
    const observer = new IntersectionObserver(
      (entries) => entries[0]?.isIntersecting && void loadMore(items.length),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, failed, items.length, loadMore]);

  async function keepCopies() {
    setKeeping(true);
    // A refused token is expired or already used: either way it is no use here any more.
    for (const { slug, token } of claims) {
      try {
        await claimResponse(token);
        forgetClaim(slug);
      } catch {
        // Network failure: keep the token for another try.
      }
    }
    setKeeping(false);
    reload();
  }

  const empty = total === 0 && partials.length === 0;

  return (
    <div className="container mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">คำตอบของฉัน</h1>

      {claims.length > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3 pl-4"
        >
          <p className="min-w-0 flex-1 text-sm">
            มีคำตอบที่ส่งจากเครื่องนี้ {claims.length} รายการ เก็บสำเนาไหม
          </p>
          <Button size="sm" disabled={keeping} onClick={() => void keepCopies()}>
            เก็บสำเนา
          </Button>
        </div>
      ) : null}

      {failed ? (
        <InlineError message="โหลดคำตอบไม่สำเร็จ" onRetry={reload} />
      ) : total === null ? (
        <SkeletonRows rows={4} />
      ) : empty ? (
        <EmptyState title="ยังไม่มีสำเนาคำตอบ เมื่อส่งฟอร์มแล้วกด เก็บสำเนา คำตอบจะมาอยู่ที่นี่" />
      ) : (
        <>
          {partials.length > 0 ? (
            <section aria-labelledby="unsent" className="space-y-2">
              <h2 id="unsent" className="text-sm font-medium text-muted-foreground">
                ยังไม่ส่ง
              </h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {partials.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                    <Logo url={p.logoUrl} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.formTitle}</p>
                      <p className="text-sm text-muted-foreground">
                        <time dateTime={p.updatedAt}>{formatWhen(p.updatedAt)}</time>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-11 sm:h-8"
                      render={<Link to="/f/$slug" params={{ slug: p.slug }} />}
                    >
                      ทำต่อ
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {items.length > 0 ? (
            <section aria-labelledby="sent" className="space-y-2">
              <h2 id="sent" className="text-sm font-medium text-muted-foreground">
                ส่งแล้ว
              </h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card">
                {items.map((r) => (
                  <li key={r.id}>
                    <Link
                      to="/me/responses/$id"
                      params={{ id: r.id }}
                      className="flex min-h-11 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
                    >
                      <Logo url={r.logoUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.formTitle}</span>
                        <span className="block text-sm text-muted-foreground">
                          เวอร์ชัน {r.versionNumber} ·{" "}
                          <time dateTime={r.submittedAt}>{formatWhen(r.submittedAt)}</time>
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div ref={sentinel} aria-hidden className="h-px" />
              {loadingMore ? <SkeletonRows rows={2} /> : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
