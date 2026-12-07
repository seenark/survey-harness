import { createApp } from "./app";
import { ENV } from "./env.server";
import { runCleanup } from "./jobs/cleanup";
import { auth, db, storage } from "./services";

createApp({ db, auth, storage, baseUrl: ENV.BETTER_AUTH_URL }).listen(3000, () => {
  console.log("Server is running on http://localhost:3000");
});

const cleanup = () =>
  runCleanup({ db, storage }).catch((error) => console.error("cleanup failed", error));
void cleanup();
setInterval(cleanup, 24 * 60 * 60 * 1000);
