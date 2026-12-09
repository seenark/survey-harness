import { Toaster } from "@survey-harness/ui/components/sonner";
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from "@tanstack/react-router";
import { ThemeProvider } from "next-themes";
import { lazy, Suspense } from "react";

import appCss from "../index.css?url";

export interface RouterAppContext {}

const Devtools = import.meta.env.DEV
  ? lazy(() =>
      import("@tanstack/react-router-devtools").then((m) => ({
        default: () => <m.TanStackRouterDevtools position="bottom-left" />,
      })),
    )
  : null;

export const Route = createRootRouteWithContext<RouterAppContext>()({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      { name: "theme-color", content: "#eff1f5", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#1e1e2e", media: "(prefers-color-scheme: dark)" },
      {
        title: "Survey Harness",
      },
      {
        name: "description",
        content:
          "Build forms by chatting with your own AI client. Preview them live, then publish a link.",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),

  component: RootDocument,
});

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <Outlet />
          <Toaster richColors />
        </ThemeProvider>
        {Devtools ? (
          <Suspense fallback={null}>
            <Devtools />
          </Suspense>
        ) : null}
        <Scripts />
      </body>
    </html>
  );
}
