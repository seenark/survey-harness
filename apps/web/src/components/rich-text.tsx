import { parseRichText, type RichNode } from "@coforms/engine";
import { cn } from "@coforms/ui/lib/utils";
import type { ReactNode } from "react";

function render(nodes: RichNode[]): ReactNode[] {
  return nodes.map((n, i): ReactNode => {
    switch (n.type) {
      case "text":
        return n.value;
      case "strong":
        return <strong key={i}>{render(n.children)}</strong>;
      case "emphasis":
        return <em key={i}>{render(n.children)}</em>;
      case "code":
        return (
          <code key={i} className="rounded bg-muted px-1 font-mono text-[0.9em]">
            {n.value}
          </code>
        );
      case "link":
        return (
          <a
            key={i}
            href={n.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-current underline underline-offset-2"
          >
            {render(n.children)}
          </a>
        );
      case "break":
        return <br key={i} />;
      case "paragraph":
        return <p key={i}>{render(n.children)}</p>;
      case "list": {
        const List = n.ordered ? "ol" : "ul";
        return (
          <List
            key={i}
            className={cn("space-y-0.5 pl-5", n.ordered ? "list-decimal" : "list-disc")}
          >
            {n.items.map((item, j) => (
              <li key={j}>{render(item)}</li>
            ))}
          </List>
        );
      }
    }
  });
}

/** Renders the ADR 0005 Markdown subset as React elements. Inline mode yields inline elements only. */
export function RichText({
  md,
  mode,
  className,
}: {
  md: string;
  mode: "inline" | "block";
  className?: string;
}) {
  const children = render(parseRichText(md, mode));
  return mode === "inline" ? (
    <span className={className}>{children}</span>
  ) : (
    <div className={cn("space-y-2", className)}>{children}</div>
  );
}
