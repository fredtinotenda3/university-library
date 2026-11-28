import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { baselineHistory, type Query } from "../../scripts/lib/baseline";
import { applyMigration, migrationFiles } from "../helpers/db";

const clients: PGlite[] = [];
afterAll(async () => { await Promise.all(clients.map((c) => c.close())); });

const journal = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../migrations/meta/_journal.json"), "utf8"));
const readSql = (tag: string) => fs.readFileSync(path.resolve(__dirname, `../../migrations/${tag}.sql`), "utf8");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function legacy() {
  const c = new PGlite();
  clients.push(c);
  const files = migrationFiles();
  for (const f of files.slice(0, -1)) await applyMigration(c, f);
  const q: Query = async (sql, params) => {
    if (params) return c.query(sql, params as any[]) as any;
    if (/;\s*\S/.test(sql.trim().replace(/;$/, ""))) { await c.exec(sql); return { rows: [] }; }
    return c.query(sql) as any;
  };
  return { c, q };
}
const quiet = { repair: false, log: () => {} };

describe("baselineHistory", () => {
  it("inserts the baseline when history is empty, and is idempotent", async () => {
    const { q } = await legacy();
    expect(await baselineHistory(q, journal, readSql, quiet)).toBe("inserted");
    expect(await baselineHistory(q, journal, readSql, quiet)).toBe("already-correct");
  });

  it("refuses stale history without --repair, repairs it with --repair", async () => {
    const { c, q } = await legacy();
    await c.exec(`create schema drizzle; create table drizzle."__drizzle_migrations"(id serial primary key, hash text not null, created_at bigint);
      insert into drizzle."__drizzle_migrations"(hash, created_at) values ('old1', 1736335902990), ('old2', 1736343290422);`);
    await expect(baselineHistory(q, journal, readSql, quiet)).rejects.toThrow(/--repair/);
    expect(await baselineHistory(q, journal, readSql, { ...quiet, repair: true })).toBe("repaired");
    const rows = (await c.query<{ hash: string; created_at: string }>(`select hash, created_at from drizzle."__drizzle_migrations"`)).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.hash).toBe(sha(readSql(journal.entries[0].tag)));
    expect(Number(rows[0]!.created_at)).toBe(journal.entries[0].when);
  });

  it("refuses when the database does not have the original schema", async () => {
    const c = new PGlite(); clients.push(c);
    const q: Query = async (s, p) => (p ? c.query(s, p as any[]) : c.query(s)) as any;
    await expect(baselineHistory(q, journal, readSql, quiet)).rejects.toThrow(/not all present/);
  });

  it("refuses when tenancy tables already exist", async () => {
    const { c, q } = await legacy();
    await applyMigration(c, migrationFiles().at(-1)!);
    await expect(baselineHistory(q, journal, readSql, quiet)).rejects.toThrow(/tenancy tables already exist/);
  });
});
