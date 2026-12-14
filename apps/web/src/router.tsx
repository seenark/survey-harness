import { Button } from "@coforms/ui/components/button";
import { Link, createRouter as createTanStackRouter } from "@tanstack/react-router";

import Loader from "./components/loader";
import { ErrorState } from "./components/states";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    context: {},
    defaultPendingComponent: () => <Loader />,
    defaultNotFoundComponent: () => (
      <ErrorState
        title="ไม่พบหน้านี้"
        action={<Button render={<Link to="/forms" />}>กลับไปที่ฟอร์ม</Button>}
      />
    ),
  });

  return router;
};

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
