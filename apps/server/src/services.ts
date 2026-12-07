import { createAuth } from "@survey-harness/auth";
import { createPrismaClient } from "@survey-harness/db";

import { ENV } from "./env.server";
import { createStorage } from "./storage";

export const db = createPrismaClient(ENV);
export const auth = createAuth(ENV, db);
export const storage = createStorage(ENV);
