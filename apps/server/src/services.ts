import { createAuth } from "@coforms/auth";
import { createPrismaClient } from "@coforms/db";

import { ENV } from "./env.server";
import { createStorage } from "./storage";

export const db = createPrismaClient(ENV);
export const auth = createAuth(ENV, db);
export const storage = createStorage(ENV);
