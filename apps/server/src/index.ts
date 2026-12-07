import { createApp } from "./app";
import { auth, db } from "./services";

createApp({ db, auth }).listen(3000, () => {
  console.log("Server is running on http://localhost:3000");
});
