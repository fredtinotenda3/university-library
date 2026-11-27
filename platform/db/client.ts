import "server-only";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import * as schema from "@/database/schema";
import { serverEnv } from "@/platform/config/server-env";
import type { Database } from "./types";

// Node has no global WebSocket constructor on every runtime we deploy to.
neonConfig.webSocketConstructor = ws;

const globalForDb = globalThis as unknown as { __emsDb?: Database };

/**
 * Pooled WebSocket client. Unlike the previous neon-http driver it supports
 * interactive transactions, which atomic borrowing and RLS context require.
 */
export function getDb(): Database {
  if (!globalForDb.__emsDb) {
    const pool = new Pool({
      connectionString: serverEnv().databaseUrlForApp,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    pool.on("error", (err) => console.error("[db] idle client error", err));
    globalForDb.__emsDb = drizzle({
      client: pool,
      schema,
      casing: "snake_case",
    }) as unknown as Database;
  }
  return globalForDb.__emsDb;
}
