/**
 * DEVELOPMENT ONLY. Creates one test account per role in an institution, with
 * random passwords written to a local file that is git-ignored.
 *
 *   npm run seed:dev                       -> institution "eduvault"
 *   npm run seed:dev -- harare-high        -> another institution
 *   npm run seed:dev -- eduvault --sample  -> also create a year, subject, class,
 *                                             assign the teacher and enrol students
 *   npm run seed:dev -- eduvault --reset   -> new passwords for the dev accounts
 *
 * Safety:
 *  - refuses to run when NODE_ENV=production;
 *  - only ever touches addresses ending in @eduvault.test (a reserved, undeliverable
 *    domain), so a real account can never be modified;
 *  - passwords are generated here with a CSPRNG, hashed with bcrypt (cost 12), and
 *    appear only in dev-users.local.txt. Safe to re-run: existing accounts are kept.
 */
import { randomInt } from "node:crypto";
import fs from "node:fs";
import { hash } from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import { institutions, memberships, users } from "../database/schema";
import { withTenant } from "../platform/db/tenant";
import { DomainError } from "../platform/errors";
import { createAcademicYear, createClass, createSubject, enrol } from "../modules/academics/service";
import { connect } from "./db";

const FILE = "dev-users.local.txt";
const DOMAIN = "eduvault.test";

type Role = "ADMIN" | "TEACHER" | "LIBRARIAN" | "BURSAR" | "MEMBER";
interface Seed { key: string; name: string; role: Role; status: "APPROVED" | "PENDING"; number: string }

const SEEDS: Seed[] = [
  { key: "admin2", name: "Dev Admin", role: "ADMIN", status: "APPROVED", number: "DEV-ADM-01" },
  { key: "teacher1", name: "Tendai Moyo", role: "TEACHER", status: "APPROVED", number: "DEV-TCH-01" },
  { key: "teacher2", name: "Rudo Chikwanha", role: "TEACHER", status: "APPROVED", number: "DEV-TCH-02" },
  { key: "librarian", name: "Farai Ncube", role: "LIBRARIAN", status: "APPROVED", number: "DEV-LIB-01" },
  { key: "bursar", name: "Lindiwe Banda", role: "BURSAR", status: "APPROVED", number: "DEV-BUR-01" },
  { key: "student1", name: "Tinashe Dube", role: "MEMBER", status: "APPROVED", number: "DEV-STU-01" },
  { key: "student2", name: "Nyasha Sibanda", role: "MEMBER", status: "APPROVED", number: "DEV-STU-02" },
  { key: "student3", name: "Kudzai Mutasa", role: "MEMBER", status: "APPROVED", number: "DEV-STU-03" },
  { key: "student4", name: "Chipo Mlambo", role: "MEMBER", status: "APPROVED", number: "DEV-STU-04" },
  { key: "pending1", name: "Pending Student", role: "MEMBER", status: "PENDING", number: "DEV-PND-01" },
];

const emailOf = (s: Seed) => `${s.key}@${DOMAIN}`;

function password(): string {
  const sets = ["abcdefghjkmnpqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", "23456789", "!@#$%^*-_=+"];
  const all = sets.join("");
  const chars = sets.map((s) => s[randomInt(s.length)]!); // one of each class
  while (chars.length < 18) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

/** email -> password from a previous run, so re-running never loses a working password. */
function readExisting(): Map<string, string> {
  const map = new Map<string, string>();
  if (!fs.existsSync(FILE)) return map;
  for (const line of fs.readFileSync(FILE, "utf8").split(/\r?\n/)) {
    const m = /^(\S+@eduvault\.test)\s+(\S+)\s+/.exec(line);
    if (m) map.set(m[1]!, m[2]!);
  }
  return map;
}

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const slug = args.find((a) => !a.startsWith("--")) ?? "eduvault";

(async () => {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed test users with NODE_ENV=production.");
  const { db, pool } = connect("DATABASE_URL");
  try {
    const [inst] = await db.select().from(institutions).where(eq(institutions.slug, slug)).limit(1);
    if (!inst) throw new Error(`Institution "${slug}" not found. Create it with: npm run institution:create -- ${slug} "Name"`);
    console.log(`Database host: ${new URL(process.env.DATABASE_URL!).host}`);
    console.log(`Institution:   ${inst.name} (${slug})\n`);

    const known = flags.has("--reset") ? new Map<string, string>() : readExisting();
    const rows: { seed: Seed; email: string; password: string | null; state: string }[] = [];

    for (const seed of SEEDS) {
      const email = emailOf(seed);
      const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      let pw = known.get(email) ?? null;
      let state = "kept";
      let userId = existing?.id;

      if (!existing) {
        pw = password();
        const [u] = await db.insert(users).values({ fullName: seed.name, email, password: await hash(pw, 12) }).returning({ id: users.id });
        userId = u!.id;
        state = "created";
      } else if (flags.has("--reset") || !pw) {
        pw = password();
        await db.update(users).set({ password: await hash(pw, 12) }).where(eq(users.id, existing.id));
        state = "password reset";
      }

      // Membership lives in a tenant context (row level security applies to the app role,
      // and this script uses the owner, but going through withTenant keeps one code path).
      await withTenant(db, { institutionId: inst.id, userId: userId! }, async (tx) => {
        const [m] = await tx
          .select({ id: memberships.id })
          .from(memberships)
          .where(and(eq(memberships.userId, userId!), eq(memberships.institutionId, inst.id)))
          .limit(1);
        if (!m) {
          await tx.insert(memberships).values({
            userId: userId!, institutionId: inst.id, role: seed.role, status: seed.status,
            memberNumber: seed.number, reviewedAt: seed.status === "APPROVED" ? new Date() : null,
          });
          if (state === "kept") state = "added to institution";
        } else {
          await tx.update(memberships).set({ role: seed.role, status: seed.status }).where(eq(memberships.id, m.id));
        }
      });
      rows.push({ seed, email, password: pw, state });
    }

    // Merge with accounts from other institutions already in the file.
    const lines = ["# Development accounts. NEVER commit or share this file. Generated by npm run seed:dev.", `# Sign in at http://localhost:3000/sign-in   (institution: ${slug})`, "# email | password | role | status", ""];
    for (const r of rows) lines.push(`${r.email.padEnd(32)} ${(r.password ?? "(unknown: run with --reset)").padEnd(20)} ${r.seed.role.padEnd(10)} ${r.seed.status}`);
    fs.writeFileSync(FILE, lines.join("\n") + "\n", { mode: 0o600 });
    for (const r of rows) console.log(`${r.state.padEnd(20)} ${r.seed.role.padEnd(10)} ${r.email}`);
    console.log(`\nCredentials written to ${FILE} (git-ignored).`);

    if (flags.has("--sample")) await sample(db, inst.id, slug);
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});

/** A year, a subject and a class with the teacher assigned and students enrolled, to try attendance and grades. */
async function sample(db: ReturnType<typeof connect>["db"], institutionId: string, slug: string) {
  const people = await db
    .select({ email: users.email, userId: users.id, membershipId: memberships.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.institutionId, institutionId), inArray(users.email, SEEDS.map(emailOf))));
  const by = (key: string) => people.find((p) => p.email === `${key}@${DOMAIN}`)!;
  const admin = by("admin2");
  const actor = { institutionId, actorUserId: admin.userId };

  await withTenant(db, { institutionId, userId: admin.userId }, async (tx) => {
    // A unique violation aborts a Postgres transaction, so each create runs in a SAVEPOINT:
    // "already exists" is then an expected outcome instead of a poisoned transaction.
    const attempt = async <T>(fn: (sp: typeof tx) => Promise<T>): Promise<T | null> => {
      try { return await tx.transaction((sp) => fn(sp as unknown as typeof tx)); }
      catch (e) { if (e instanceof DomainError && /TAKEN/.test(e.code)) return null; throw e; }
    };
    const year = (await attempt((sp) => createAcademicYear(sp, actor, { name: "2026", startDate: "2026-01-12", endDate: "2026-12-04", isCurrent: true })))
      ?? (await tx.query.academicYears.findFirst({ where: (y, { eq: e }) => e(y.name, "2026") }))!;
    const subject = (await attempt((sp) => createSubject(sp, actor, { code: "MATH101", name: "Mathematics" })))
      ?? (await tx.query.subjects.findFirst({ where: (s, { eq: e }) => e(s.code, "MATH101") }))!;
    const cls = (await attempt((sp) => createClass(sp, actor, { name: "Form 1A", academicYearId: year.id, subjectId: subject.id, teacherMembershipId: by("teacher1").membershipId })))
      ?? (await tx.query.classes.findFirst({ where: (c, { eq: e }) => e(c.name, "Form 1A") }))!;
    for (const k of ["student1", "student2", "student3", "student4"]) {
      try { await enrol(tx, actor, { classId: cls.id, membershipId: by(k).membershipId }); }
      catch (e) { if (!(e instanceof DomainError && e.code === "ALREADY_ENROLLED")) throw e; }
    }
  });
  console.log(`Sample data ready in "${slug}": class Form 1A (MATH101), teacher1 assigned, students 1-4 enrolled.`);
}
