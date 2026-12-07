import { createAuth } from "@survey-harness/auth";
import { createPrismaClient } from "@survey-harness/db";

import { ENV } from "./env.server";

export const db = createPrismaClient(ENV);
export const auth = createAuth(ENV, db);
