import { Link } from "@tanstack/react-router";

import UserMenu from "./user-menu";

export default function Header() {
  const linkClass = "text-sm text-muted-foreground transition-colors hover:text-foreground";

  return (
    <header className="border-b">
      <div className="flex items-center justify-between px-4 py-2">
        <nav className="flex items-center gap-6">
          <Link to="/forms" className="text-sm font-semibold">
            Survey Harness
          </Link>
          <Link
            to="/forms"
            className={linkClass}
            activeProps={{ className: "text-sm text-foreground" }}
          >
            Forms
          </Link>
          {/* Plain anchor: the AI clients route is created by a sibling. */}
          <a href="/settings/clients" className={linkClass}>
            AI clients
          </a>
        </nav>
        <UserMenu />
      </div>
    </header>
  );
}
