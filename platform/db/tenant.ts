import { sql } from "drizzle-orm";
import type { Database, Tx } from "./types";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface TenantScope {
  institutionId: string;
  userId?: string;
}

/**
 * Runs `fn` inside a transaction whose row level security context is pinned to
 * one institution (and optionally one user).
 *
 * `set_config(..., true)` is transaction-local, so the setting can never leak to
 * another request that reuses the pooled connection. All tenant data access
 * MUST go through this function; a query issued outside it sees zero rows.
 */
export async function withTenant<T>(
  db: Database,
  scope: TenantScope,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!UUID_RE.test(scope.institutionId)) {
    throw new Error("withTenant: institutionId must be a UUID");
  }
  if (scope.userId !== undefined && !UUID_RE.test(scope.userId)) {
    throw new Error("withTenant: userId must be a UUID");
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.institution_id', ${scope.institutionId}, true),
                 set_config('app.user_id', ${scope.userId ?? ""}, true)`,
    );
    return fn(tx);
  });
}

/** True for a Postgres unique violation, optionally on a named constraint/index. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint?: string; cause?: unknown };
  const hit = e?.code === "23505" ? e : (e?.cause as typeof e | undefined);
  if (hit?.code !== "23505") return false;
  return constraint ? hit.constraint === constraint : true;
}

/** True for a Postgres check violation (23514), optionally on a named constraint. */
export function isCheckViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint?: string; cause?: unknown };
  const hit = e?.code === "23514" ? e : (e?.cause as typeof e | undefined);
  if (hit?.code !== "23514") return false;
  return constraint ? hit.constraint === constraint : true;
}
