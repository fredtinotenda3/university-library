/**
 * Operator procedure: make one ACCOUNT unrecognisable (name, e-mail, password) when the person cannot do it themselves.
 *   npm run erase-user -- someone@example.com            dry run: shows what would happen
 *   npm run erase-user -- someone@example.com --apply    does it
 * Run as the OWNER. It refuses if the person still has an approved membership anywhere: remove those first with the
 * administrator's “Erase” (Data protection page). Records that reference the account (marks, fees) are kept, as designed.
 */
import { randomBytes } from "node:crypto";
import { connect } from "./db";

const email = process.argv[2]?.trim().toLowerCase();
const apply = process.argv.includes("--apply");

(async () => {
  if (!email || email.startsWith("--") || !/^[^@\s]+@[^@\s]+$/.test(email)) {
    console.error("Usage: npm run erase-user -- <email> [--apply]");
    process.exit(2);
  }
  const { pool } = connect("DATABASE_URL");
  try {
    const u = await pool.query<{ id: string; full_name: string }>(`select id, full_name from users where email = $1`, [email]);
    const user = u.rows[0];
    if (!user) throw new Error("No account has that e-mail address.");
    const live = await pool.query<{ n: number }>(
      `select count(*)::int as n from memberships where user_id = $1 and status = 'APPROVED' and member_number not like 'ERASED-%'`,
      [user.id],
    );
    const n = live.rows[0]?.n ?? 0;
    if (n > 0) throw new Error(`${n} active membership(s) remain. Erase them first (administrator → Data protection).`);
    console.log(`${apply ? "Erasing" : "Would erase"} account ${user.id} (${user.full_name}).`);
    if (!apply) return console.log("Dry run. Add --apply to do it.");
    await pool.query(
      `update users set full_name = 'Deleted user', email = $2, password = $3, university_id = null, university_card = null where id = $1`,
      [user.id, `deleted-${user.id}@invalid.example`, `!deleted-${randomBytes(24).toString("hex")}`],
    );
    await pool.query(`update account_tokens set used_at = now() where user_id = $1 and used_at is null`, [user.id]);
    console.log("Done.");
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
