/**
 * Operator-only: creates an institution (tenant). The web application cannot do
 * this: its database role has no INSERT on `institutions` by design.
 *
 *   npm run institution:create -- <slug> "<Name>" [HIGH_SCHOOL|COLLEGE|UNIVERSITY] [timezone]
 *
 * Then: the first administrator registers at /join/<slug> and you run
 *   npm run admin:promote -- their@email.com <slug>
 */
import { newInstitutionSchema } from "../lib/validations";
import { createInstitution } from "../modules/institutions/service";
import { DomainError } from "../platform/errors";
import { connect } from "./db";

const [slug, name, type = "UNIVERSITY", timezone = "Africa/Harare"] = process.argv.slice(2);

(async () => {
  if (!slug || !name) {
    throw new Error('Usage: npm run institution:create -- <slug> "<Name>" [HIGH_SCHOOL|COLLEGE|UNIVERSITY] [timezone]');
  }
  const parsed = newInstitutionSchema.safeParse({ slug, name, type, timezone, loanDays: 7, maxActiveLoans: 5 });
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"));
  }
  const { db, pool } = connect("DATABASE_URL");
  try {
    const row = await createInstitution(db, parsed.data);
    console.log(`Created "${row.name}" (slug: ${row.slug}).`);
    console.log(`Registration link path: /join/${row.slug}`);
    console.log(`After the first person registers there: npm run admin:promote -- their@email.com ${row.slug}`);
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof DomainError || e instanceof Error ? e.message : e);
  process.exit(1);
});
