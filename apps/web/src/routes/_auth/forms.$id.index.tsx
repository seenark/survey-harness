import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_auth/forms/$id/")({
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/forms/$id/design", params, replace: true });
  },
});
