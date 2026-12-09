import { Link } from "@tanstack/react-router";
import { BotIcon, ClipboardListIcon, FileTextIcon } from "lucide-react";

import { ThemeToggle } from "@/components/theme-toggle";

import UserMenu from "./user-menu";

const linkClass =
  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const activeProps = { className: "bg-muted text-foreground" };

export default function Header() {
  return (
    <header className="sticky top-0 z-40 border-b bg-card/80 backdrop-blur">
      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <nav className="flex min-w-0 items-center gap-1 sm:gap-2">
          <Link
            to="/forms"
            aria-label="Survey Harness"
            className="mr-1 flex items-center gap-2 rounded-md font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:mr-3"
          >
            <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <ClipboardListIcon className="size-4" />
            </span>
            <span className="hidden sm:inline">Survey Harness</span>
          </Link>
          <Link to="/forms" aria-label="Forms" className={linkClass} activeProps={activeProps}>
            <FileTextIcon className="size-4" />
            <span className="hidden sm:inline">Forms</span>
          </Link>
          <Link
            to="/settings/clients"
            aria-label="AI clients"
            className={linkClass}
            activeProps={activeProps}
          >
            <BotIcon className="size-4" />
            <span className="hidden sm:inline">AI clients</span>
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-1">
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>
    </header>
  );
}
