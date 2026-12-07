import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { fetchMe } from "@/lib/me";

export const Route = createFileRoute("/_auth")({
  ssr: false,
  component: AuthLayout,
  beforeLoad: async () => {
    const me = await fetchMe();
    if (!me) {
      throw redirect({ to: "/login" });
    }
    return { me };
  },
});

function AuthLayout() {
  return <Outlet />;
}
