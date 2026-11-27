/**
 * Makes an existing person an approved ADMINISTRATOR of an institution.
 * Needed once on a fresh database, because the first administrator cannot
 * approve themselves.   npm run admin:promote -- someone@example.com [slug]
 */
import { and, eq } from "drizzle-orm";
import { institutions, memberships, users } from "../database/schema";
import { withTenant } from "../platform/db/tenant";
import { connect } from "./db";

const [email, slug = "default"] = process.argv.slice(2);
if (!email) {
  console.error("Usage: npm run admin:promote -- <email> [institution-slug]");
  process.exit(1);
}

const { db, pool } = connect("DATABASE_URL");

(async () => {
  const [inst] = await db.select().from(institutions).where(eq(institutions.slug, slug)).limit(1);
  if (!inst) throw new Error(`Institution "${slug}" not found.`);
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  if (!user) throw new Error(`No account with email ${email}. Sign up first, then run this again.`);

  const updated = await withTenant(db, { institutionId: inst.id, userId: user.id }, (tx) =>
    tx
      .update(memberships)
      .set({ role: "ADMIN", status: "APPROVED", reviewedAt: new Date() })
      .where(and(eq(memberships.userId, user.id), eq(memberships.institutionId, inst.id)))
      .returning({ id: memberships.id }),
  );
  if (updated.length === 0) throw new Error(`${email} is not a member of "${slug}".`);
  console.log(`${email} is now an approved administrator of "${inst.name}".`);
})()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
