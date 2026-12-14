import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import Header from "@/components/header";
import { NoWorkspace } from "@/components/no-workspace";
import { fetchMe } from "@/lib/me";

export const Route = createFileRoute("/_auth")({
  ssr: false,
  component: AuthLayout,
  beforeLoad: async ({ location }) => {
    const me = await fetchMe();
    if (!me) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    return { me };
  },
});

function AuthLayout() {
  const { me } = Route.useRouteContext();
  return (
    <div className="flex min-h-svh flex-col">
      <Header canBuild={me.workspace !== null} />
      <div className="min-h-0 flex-1 bg-background">
        {me.workspace ? <Outlet /> : <NoWorkspace />}
      </div>
    </div>
  );
}
