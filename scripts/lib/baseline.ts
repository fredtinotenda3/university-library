import { createHash } from "node:crypto";

export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, any>[] }>;
export type JournalEntry = { tag: string; when: number };

export const FIRST_NEW_TAG = "0001_tenancy_and_hardening";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Makes drizzle's history table say "everything before the tenancy migration is
 * applied" for a database whose tables were created outside drizzle migrate
 * (for example `drizzle-kit push`, or an older migration set).
 *
 * drizzle's migrator applies every journal entry whose `when` is newer than the
 * newest row in drizzle.__drizzle_migrations, so rows written under older
 * timestamps make it replay 0000 and fail with `type "borrow_status" already exists`.
 */
export async function baselineHistory(
  q: Query,
  journal: { entries: JournalEntry[] },
  readSql: (tag: string) => string,
  opts: { repair: boolean; log?: (m: string) => void },
): Promise<"inserted" | "already-correct" | "repaired"> {
  const log = opts.log ?? console.log;

  const cut = journal.entries.findIndex((e) => e.tag === FIRST_NEW_TAG);
  if (cut < 1) throw new Error(`Journal entry ${FIRST_NEW_TAG} not found (or nothing precedes it).`);
  const expected = journal.entries.slice(0, cut).map((e) => ({ tag: e.tag, when: e.when, hash: sha256(readSql(e.tag)) }));

  const tenancy = await q(`select to_regclass('public.institutions') is not null as present`);
  if (tenancy.rows[0]?.present) {
    throw new Error("The tenancy tables already exist. Do not baseline; run `npm run db:migrate` (or check the history table).");
  }
  const shape = await q(
    `select table_name as t from information_schema.tables where table_schema = 'public' and table_name in ('users','books','borrow_records')`,
  );
  if (shape.rows.length !== 3) {
    throw new Error("users/books/borrow_records are not all present. This database does not match the original schema; do not baseline. Run db:migrate on an empty database instead.");
  }
  const enums = await q(`select typname from pg_type where typname in ('status','role','borrow_status')`);
  if (enums.rows.length !== 3) throw new Error("Expected enums status, role and borrow_status were not found. Aborting.");

  await q(`create schema if not exists drizzle`);
  await q(`create table if not exists drizzle."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`);
  const rows = (await q(`select id, hash, created_at from drizzle."__drizzle_migrations" order by id`)).rows;

  const matches =
    rows.length === expected.length &&
    rows.every((r, i) => r.hash === expected[i]!.hash && Number(r.created_at) === expected[i]!.when);
  if (matches) {
    log("Migration history is already correct. Run: npm run db:migrate");
    return "already-correct";
  }

  if (rows.length > 0) {
    log(`Existing history (${rows.length} row(s)) does not match the current migration files:`);
    for (const r of rows) log(`  id=${r.id} created_at=${r.created_at} hash=${String(r.hash).slice(0, 12)}…`);
    for (const e of expected) log(`  expected ${e.tag} created_at=${e.when} hash=${e.hash.slice(0, 12)}…`);
    if (!opts.repair) {
      throw new Error("Re-run with --repair to replace this bookkeeping:  npm run db:baseline -- --repair");
    }
  }

  // Hashes are hex and `when` is a number, so literals are safe; one statement
  // string runs as a single implicit transaction (all or nothing).
  const values = expected.map((e) => `('${e.hash}', ${Number(e.when)})`).join(", ");
  await q(`delete from drizzle."__drizzle_migrations"; insert into drizzle."__drizzle_migrations" (hash, created_at) values ${values};`);
  for (const e of expected) log(`Marked ${e.tag} as applied.`);
  log("Done. Now run: npm run db:migrate");
  return rows.length > 0 ? "repaired" : "inserted";
}
