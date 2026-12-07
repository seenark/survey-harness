import { createApp } from "./app";
import { ENV } from "./env.server";
import { auth, db } from "./services";

createApp({ db, auth, baseUrl: ENV.BETTER_AUTH_URL }).listen(3000, () => {
  console.log("Server is running on http://localhost:3000");
});
