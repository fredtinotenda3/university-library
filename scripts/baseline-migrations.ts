/**
 * One-off, for databases whose tables were created WITHOUT a matching drizzle
 * migration history (`drizzle-kit push`, or an older migration set). Then
 * `db:migrate` replays 0000 and fails with `type "borrow_status" already exists`.
 *
 * Records every migration BEFORE `0001_tenancy_and_hardening` as applied so only
 * the tenancy migration runs. Verifies the original tables and enums exist first.
 *   npm run db:baseline              (empty history)
 *   npm run db:baseline -- --repair  (history exists but is out of step)
 */
import fs from "node:fs";
import path from "node:path";
import { connect } from "./db";
import { baselineHistory } from "./lib/baseline";

(async () => {
  const { pool } = connect("DATABASE_URL");
  try {
    const journal = JSON.parse(fs.readFileSync("migrations/meta/_journal.json", "utf8"));
    await baselineHistory(
      (sql, params) => pool.query(sql, params as unknown[] | undefined) as Promise<{ rows: Record<string, any>[] }>,
      journal,
      (tag) => fs.readFileSync(path.join("migrations", `${tag}.sql`), "utf8"),
      { repair: process.argv.includes("--repair") },
    );
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
