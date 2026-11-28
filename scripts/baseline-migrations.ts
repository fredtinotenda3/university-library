/**
 * One-off, for databases whose tables were created WITHOUT drizzle's migration
 * history (for example with `drizzle-kit push`). `db:migrate` then tries to
 * replay the first migration and fails with `type "borrow_status" already exists`.
 *
 * This records every migration BEFORE `0001_tenancy_and_hardening` as already
 * applied, so only the tenancy migration runs. It first checks the database
 * really has the original tables and enums and refuses otherwise.
 *   npm run db:baseline
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { connect } from "./db";

const FIRST_NEW_TAG = "0001_tenancy_and_hardening";

(async () => {
  const { pool } = connect("DATABASE_URL");
  try {
    const journal = JSON.parse(fs.readFileSync("migrations/meta/_journal.json", "utf8")) as {
      entries: { tag: string; when: number }[];
    };

    await pool.query(`create schema if not exists drizzle`);
    await pool.query(
      `create table if not exists drizzle."__drizzle_migrations" (id serial primary key, hash text not null, created_at bigint)`,
    );
    const existing = await pool.query(`select count(*)::int as n from drizzle."__drizzle_migrations"`);
    if (existing.rows[0].n > 0) {
      console.log("Migration history already exists; nothing to baseline.");
      return;
    }

    const shape = await pool.query<{ t: string }>(
      `select table_name as t from information_schema.tables where table_schema = 'public' and table_name in ('users','books','borrow_records')`,
    );
    if (shape.rows.length !== 3) {
      throw new Error("users/books/borrow_records are not all present. This database does not match the original schema; do not baseline. Run db:migrate on an empty database instead.");
    }
    const enums = await pool.query<{ typname: string }>(
      `select typname from pg_type where typname in ('status','role','borrow_status')`,
    );
    if (enums.rows.length !== 3) {
      throw new Error("Expected enums status, role and borrow_status were not found. Aborting.");
    }

    const cut = journal.entries.findIndex((e) => e.tag === FIRST_NEW_TAG);
    if (cut < 1) throw new Error(`Journal entry ${FIRST_NEW_TAG} not found (or nothing precedes it).`);
    for (const entry of journal.entries.slice(0, cut)) {
      const tag = entry.tag;
      const sqlText = fs.readFileSync(path.join("migrations", `${tag}.sql`), "utf8");
      const hash = createHash("sha256").update(sqlText).digest("hex");
      await pool.query(`insert into drizzle."__drizzle_migrations" (hash, created_at) values ($1, $2)`, [hash, entry.when]);
      console.log(`Marked ${tag} as applied.`);
    }
    console.log("Done. Now run: npm run db:migrate");
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
