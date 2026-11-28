/**
 * Finds users who hold the same title more than once at the same time (a result
 * of the old non-atomic borrow flow). The tenancy migration refuses to run until
 * these are resolved.
 *   npm run db:fix-duplicate-loans            -> preview only
 *   npm run db:fix-duplicate-loans -- --apply -> keep the oldest loan of each pair,
 *                                                mark the extra ones RETURNED today
 */
import { connect } from "./db";
import { closeDuplicateLoans, findDuplicateLoans } from "./lib/duplicate-loans";

(async () => {
  const { pool } = connect("DATABASE_URL");
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params as unknown[] | undefined) as Promise<{ rows: Record<string, any>[] }>;
  try {
    const rows = await findDuplicateLoans(q);
    if (rows.length === 0) {
      console.log("No duplicate active loans. Run: npm run db:migrate");
      return;
    }
    for (const r of rows) {
      console.log(`${r.keep ? "KEEP  " : "CLOSE "} loan ${r.id}  user ${r.user_id}  "${r.title}"  borrowed ${r.borrow_date}`);
    }
    if (!process.argv.includes("--apply")) {
      console.log("\nPreview only. To close the CLOSE rows run: npm run db:fix-duplicate-loans -- --apply");
      return;
    }
    const n = await closeDuplicateLoans(q);
    console.log(`\nClosed ${n} duplicate loan(s). Now run: npm run db:migrate`);
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
