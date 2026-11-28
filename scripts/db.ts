import { config } from "dotenv";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "../database/schema";
import type { Database } from "../platform/db/types";

// Next.js reads .env and .env.local; scripts must read both too (.env.local wins).
config({ path: ".env.local" });
config({ path: ".env" });
neonConfig.webSocketConstructor = ws;

/** Connects with the given env var. Scripts run outside Next.js, so they read .env.local themselves. */
export function connect(envVar: "DATABASE_URL" | "APP_DATABASE_URL") {
  const url = process.env[envVar];
  if (!url) throw new Error(`${envVar} is not set (checked .env.local and the environment).`);
  const pool = new Pool({ connectionString: url, max: 2 });
  const db = drizzle({ client: pool, schema, casing: "snake_case" }) as unknown as Database;
  return { db, pool };
}
