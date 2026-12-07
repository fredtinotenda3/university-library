/**
 * Housekeeping for data that should not live forever. Run as the OWNER (the app role cannot delete these rows).
 *   npm run purge            shows what would go
 *   npm run purge -- --apply deletes it
 * Removes: used or expired account links older than 30 days, and answered or expired parent invitations older than 90 days.
 * Schedule it monthly (see docs/runbooks/data-protection.md).
 */
import { connect } from "./db";

const apply = process.argv.includes("--apply");

(async () => {
  const { pool } = connect("DATABASE_URL");
  try {
    const jobs = [
      { name: "account links", where: `from account_tokens where (used_at is not null or expires_at < now()) and greatest(coalesce(used_at, expires_at), expires_at) < now() - interval '30 days'` },
      { name: "parent invitations", where: `from guardian_invites where (accepted_at is not null or revoked_at is not null or expires_at < now()) and greatest(coalesce(accepted_at, revoked_at, expires_at), expires_at) < now() - interval '90 days'` },
    ];
    for (const j of jobs) {
      if (apply) {
        const r = await pool.query(`delete ${j.where}`);
        console.log(`Deleted ${r.rowCount} ${j.name}.`);
      } else {
        const r = await pool.query<{ n: number }>(`select count(*)::int as n ${j.where}`);
        console.log(`Would delete ${r.rows[0]?.n ?? 0} ${j.name}. Add --apply to do it.`);
      }
    }
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
