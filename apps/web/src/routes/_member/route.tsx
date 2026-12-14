import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import Header from "@/components/header";
import { fetchMe } from "@/lib/me";

/** Pages for any signed-in user: a Member with or without a Workspace. */
export const Route = createFileRoute("/_member")({
  ssr: false,
  component: MemberLayout,
  beforeLoad: async ({ location }) => {
    const me = await fetchMe();
    if (!me) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    return { me };
  },
});

function MemberLayout() {
  const { me } = Route.useRouteContext();
  return (
    <div className="flex min-h-svh flex-col">
      <Header canBuild={me.workspace !== null} />
      <div className="min-h-0 flex-1 bg-background">
        <Outlet />
      </div>
    </div>
  );
}
