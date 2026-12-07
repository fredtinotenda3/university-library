/**
 * Post-deploy safety check. Fails (exit 1) if row level security would not
 * actually protect tenants for the role the application connects as.
 *   npm run db:verify-rls
 * Reads APP_DATABASE_URL (the runtime role) and DATABASE_URL (to inspect it).
 */
import { connect } from "./db";

const TABLES = ["books", "borrow_records", "memberships", "audit_logs", "academic_years", "subjects", "classes", "enrolments", "attendance_records", "assessments", "marks", "timetable_slots", "fee_charges", "fee_payments", "announcements", "announcement_reads", "guardian_links", "guardian_invites", "fee_reminders"];

(async () => {
  const app = connect("APP_DATABASE_URL");
  const owner = process.env.DATABASE_URL ? connect("DATABASE_URL") : null;
  const problems: string[] = [];

  const role = await app.pool.query<{ name: string; rolsuper: boolean; rolbypassrls: boolean }>(
    `select current_user as name, r.rolsuper, r.rolbypassrls
       from pg_roles r where r.rolname = current_user`,
  );
  const me = role.rows[0];
  console.log(`Application role: ${me.name}`);
  if (me.rolsuper) problems.push("The application role is a SUPERUSER; RLS is bypassed.");
  if (me.rolbypassrls) problems.push("The application role has BYPASSRLS; RLS is bypassed. Use scripts/sql/create-app-role.sql.");

  for (const t of TABLES) {
    const r = await app.pool.query<{ on: boolean; forced: boolean }>(
      `select relrowsecurity as on, relforcerowsecurity as forced from pg_class where oid = $1::regclass`,
      [`public.${t}`],
    );
    const row = r.rows[0];
    if (!row.on || !row.forced) problems.push(`Table ${t}: RLS enabled=${row.on}, forced=${row.forced}.`);
  }

  // Behavioural proof: with no tenant context the app role must see nothing.
  for (const t of TABLES) {
    const r = await app.pool.query<{ n: number }>(`select count(*)::int as n from ${t}`);
    const n = r.rows[0].n;
    if (n !== 0) problems.push(`Table ${t}: ${n} rows visible without a tenant context.`);
  }

  // institutions: readable by everyone (sign-up looks a slug up), writable only for
  // the caller's own row. ENABLE without FORCE, so only the enabled flag is checked.
  const inst = await app.pool.query<{ on: boolean }>(
    `select relrowsecurity as on from pg_class where oid = 'public.institutions'::regclass`,
  );
  if (!inst.rows[0]?.on) problems.push("Table institutions: RLS is not enabled (run npm run db:migrate).");
  try {
    const upd = await app.pool.query(`update institutions set name = name`);
    if ((upd.rowCount ?? 0) !== 0) problems.push(`Table institutions: ${upd.rowCount} rows updatable without a tenant context.`);
  } catch (e) {
    problems.push(
      `The application role cannot update institution settings (${e instanceof Error ? e.message : e}). Re-run scripts/sql/create-app-role.sql.`,
    );
  }

  await app.pool.end();
  await owner?.pool.end();

  if (problems.length) {
    console.error("\nRLS VERIFICATION FAILED:\n - " + problems.join("\n - "));
    process.exit(1);
  }
  console.log("RLS verification passed: tenants are isolated for the application role.");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
