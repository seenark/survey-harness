import { Link } from "@tanstack/react-router";

import { Wordmark } from "@/components/wordmark";

import UserMenu from "./user-menu";

const linkClass =
  "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const activeProps = { className: "bg-muted text-foreground" };

/** `canBuild` is false for a Member without a Workspace: the shell shows only คำตอบของฉัน. */
export default function Header({ canBuild }: { canBuild: boolean }) {
  return (
    <header className="bar-translucent sticky top-0 z-40 border-b">
      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <nav className="flex min-w-0 items-center gap-1 sm:gap-2">
          <Link
            to={canBuild ? "/forms" : "/me/responses"}
            aria-label="coforms"
            className="mr-2 rounded-md text-base focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:mr-4"
          >
            <Wordmark />
          </Link>
          {canBuild ? (
            <>
              <Link to="/forms" className={linkClass} activeProps={activeProps}>
                ฟอร์ม
              </Link>
              <Link to="/connections" className={linkClass} activeProps={activeProps}>
                การเชื่อมต่อ
              </Link>
            </>
          ) : (
            <Link to="/me/responses" className={linkClass} activeProps={activeProps}>
              คำตอบของฉัน
            </Link>
          )}
        </nav>
        <div className="flex shrink-0 items-center gap-1">
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
