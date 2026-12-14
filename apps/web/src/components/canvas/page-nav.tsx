import { useEffect, useRef } from "react";

export type PagePill = {
  id: string;
  /** Title without rich text; empty when the Section has none. */
  title: string;
  /** Hidden for the current test answers. */
  hidden: boolean;
  /** Has an Issue or an open comment. */
  flagged: boolean;
};

/** Every page of a paged Form, one tap away with no validation; scrolls sideways when narrow. */
export function PageNav({
  pages,
  current,
  onSelect,
}: {
  pages: PagePill[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  // Bring the current page into the strip's view without moving the page itself.
  useEffect(() => {
    const el = strip.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !active) return;
    const left = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    el.scrollTo({
      left,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }, [current]);

  return (
    <nav aria-label="หน้าของแบบสอบถาม">
      <div ref={strip} className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {pages.map((p, i) => {
          const active = p.id === current;
          return (
            <button
              key={p.id}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onSelect(p.id)}
              className={`relative inline-flex min-h-9 max-w-56 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : `bg-card hover:bg-muted ${p.hidden ? "text-muted-foreground opacity-70" : ""}`
              }`}
            >
              <span className="tabular-nums">{i + 1}</span>
              {p.title ? <span className="truncate">{p.title}</span> : null}
              {p.hidden ? (
                <span
                  className={`shrink-0 rounded-full px-1.5 text-xs ${
                    active ? "bg-primary-foreground/20" : "bg-muted"
                  }`}
                >
                  ซ่อน
                </span>
              ) : null}
              {p.flagged ? (
                <>
                  <span
                    aria-hidden
                    className={`size-1.5 shrink-0 rounded-full ${
                      active ? "bg-primary-foreground" : "bg-warning"
                    }`}
                  />
                  <span className="sr-only">มีประเด็นที่ต้องดูหรือความคิดเห็นที่ยังเปิดอยู่</span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
