/**
 * Creates a fictional school for demonstrations, in its OWN institution, so real schools are never touched.
 *
 *   npm run seed:demo -- greenfield-demo --yes
 *
 * - Prints the database host first and does nothing without --yes.
 * - Refuses if the institution already exists (use another slug, or delete that institution first).
 * - Accounts use the reserved, undeliverable domain <slug>.test, so no real mailbox can be affected, and no e-mail is sent.
 * - Passwords are random and written only to demo-users.local.txt (git-ignored). Everyone else's password is random and unknown.
 */
import fs from "node:fs";
import { hash } from "bcryptjs";
import { connect } from "./db";
import { seedDemo } from "./lib/demo-seed";

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("--")) ?? "greenfield-demo";
const FILE = "demo-users.local.txt";

(async () => {
  const { db, pool } = connect("DATABASE_URL");
  try {
    const host = new URL(process.env.DATABASE_URL!).host;
    console.log(`Database host: ${host}\nNew demo institution: ${slug}\n`);
    if (!args.includes("--yes")) {
      console.log("This adds about 70 fictional accounts and a few thousand records. Re-run with --yes to continue.");
      return;
    }
    const started = Date.now();
    const { institution, credentials } = await seedDemo(db, {
      slug,
      hashPassword: (p) => hash(p, 12),
      log: (m) => console.log(`  ${m}`),
    });
    const lines = [
      "# Demo school logins. NEVER commit or share this file.",
      `# Institution slug: ${institution.slug}   Sign in at /sign-in`,
      "# email | password | role | name",
      "",
      ...credentials.map((c) => `${c.email.padEnd(40)} ${c.password.padEnd(20)} ${c.role.padEnd(10)} ${c.name}`),
    ];
    fs.writeFileSync(FILE, lines.join("\n") + "\n", { mode: 0o600 });
    console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)}s. Logins written to ${FILE} (git-ignored).`);
  } finally {
    await pool.end();
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
