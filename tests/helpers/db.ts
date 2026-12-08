import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import fs from "node:fs";
import path from "node:path";
import * as schema from "@/database/schema";
import type { Database } from "@/platform/db/types";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");

export function migrationFiles(): string[] {
  const journal = JSON.parse(
    fs.readFileSync(path.join(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  return journal.entries.map((e) => path.join(MIGRATIONS_DIR, `${e.tag}.sql`));
}

/** Migrations before the tenancy migration (the "legacy" schema), the tenancy migration itself, and anything after it. */
export function splitMigrations() {
  const files = migrationFiles();
  const i = files.findIndex((f) => f.endsWith("0001_tenancy_and_hardening.sql"));
  if (i < 1) throw new Error("tenancy migration not found in the journal");
  return { legacy: files.slice(0, i), tenancy: files[i]!, later: files.slice(i + 1) };
}

export async function applyMigration(client: PGlite, file: string) {
  const sqlText = fs.readFileSync(file, "utf8");
  for (const statement of sqlText.split("--> statement-breakpoint")) {
    if (statement.trim()) await client.exec(statement);
  }
}

/** Restricted role mirroring scripts/sql/create-app-role.sql. */
export async function createAppRole(client: PGlite) {
  await client.exec(`
    CREATE ROLE ems_app NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO ems_app;
    GRANT SELECT ON institutions TO ems_app;
    GRANT UPDATE (name, type, timezone, loan_days, max_active_loans, grade_scale) ON institutions TO ems_app;
    GRANT SELECT, INSERT, UPDATE ON users, memberships, books, borrow_records TO ems_app;
    GRANT SELECT, INSERT, UPDATE ON academic_years, subjects, classes, enrolments, attendance_records, assessments, marks TO ems_app;
    GRANT SELECT, INSERT ON audit_logs TO ems_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON timetable_slots TO ems_app;
    GRANT SELECT, INSERT, UPDATE ON fee_charges, fee_payments TO ems_app;
    GRANT SELECT, INSERT ON announcements, announcement_reads TO ems_app;
    GRANT UPDATE (archived_at, archived_by) ON announcements TO ems_app;
    GRANT SELECT, INSERT ON guardian_links TO ems_app;
    GRANT UPDATE (revoked_at, revoked_by) ON guardian_links TO ems_app;
    GRANT SELECT, INSERT ON guardian_invites TO ems_app;
    GRANT SELECT, INSERT ON fee_reminders TO ems_app;
    GRANT UPDATE (accepted_at, accepted_by, revoked_at) ON guardian_invites TO ems_app;
    GRANT SELECT, INSERT ON account_tokens TO ems_app;
    GRANT UPDATE (used_at) ON account_tokens TO ems_app;
    GRANT DELETE ON academic_years, subjects, classes, assessments, books TO ems_app;
    GRANT UPDATE (title, body) ON announcements TO ems_app;
    GRANT UPDATE (relationship) ON guardian_links TO ems_app;
    GRANT EXECUTE ON FUNCTION app_current_institution(), app_current_user() TO ems_app;
  `);
}

export interface TestDb {
  client: PGlite;
  /** Runs as the restricted application role: row level security applies. */
  db: Database;
  /** Runs `fn` as the table owner (superuser): bypasses RLS, for fixtures. */
  asOwner<T>(fn: (db: Database) => Promise<T>): Promise<T>;
}

export async function createTestDb(): Promise<TestDb> {
  const client = new PGlite();
  for (const file of migrationFiles()) await applyMigration(client, file);
  await createAppRole(client);

  const db = drizzle(client, { schema, casing: "snake_case" }) as unknown as Database;

  await client.exec("SET ROLE ems_app");
  return {
    client,
    db,
    async asOwner(fn) {
      await client.exec("RESET ROLE");
      try {
        return await fn(db);
      } finally {
        await client.exec("SET ROLE ems_app");
      }
    },
  };
}

/**
 * drizzle-orm >= 0.45 wraps driver errors (DrizzleQueryError); the Postgres
 * message lives on `.cause`. Assert against both so tests do not depend on that.
 */
export async function expectDbError(promise: Promise<unknown>, pattern: RegExp) {
  let caught: unknown;
  try {
    await promise;
  } catch (e) {
    caught = e;
  }
  if (!caught) throw new Error("Expected the query to fail, but it succeeded.");
  const e = caught as { message?: string; cause?: { message?: string } };
  const text = `${e.message ?? ""} ${e.cause?.message ?? ""}`;
  if (!pattern.test(text)) throw new Error(`Database error did not match ${pattern}: ${text}`);
}
