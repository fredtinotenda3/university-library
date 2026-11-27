import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "@/database/schema";

/**
 * Driver-agnostic database handle. Both the Neon WebSocket pool used at runtime
 * and PGlite used in tests satisfy it, so the service layer is tested against a
 * real Postgres engine without mocks.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export type Tx = Database;
