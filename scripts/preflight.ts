/**
 * Pre-deployment checklist for one environment. Reads .env.local / .env like the other scripts.
 *   npm run preflight
 * Exits 1 on any ERROR; warnings do not fail it.
 */
import fs from "node:fs";
import { connect } from "./db";

const errors: string[] = [];
const warnings: string[] = [];
const env = process.env;
const isProd = env.NODE_ENV === "production";

const need = (name: string, ok: boolean, msg: string) => {
  if (!ok) errors.push(`${name}: ${msg}`);
};
const advise = (name: string, ok: boolean, msg: string) => {
  if (!ok) warnings.push(`${name}: ${msg}`);
};

(async () => {
  need("AUTH_SECRET", (env.AUTH_SECRET ?? "").length >= 32, "must be set and at least 32 characters.");
  need("DATABASE_URL", !!env.DATABASE_URL, "owner connection is needed for migrations.");
  need("APP_DATABASE_URL", !!env.APP_DATABASE_URL, "the restricted ems_app connection is required, otherwise row level security does not protect tenants.");
  if (env.DATABASE_URL && env.APP_DATABASE_URL) {
    need("APP_DATABASE_URL", env.DATABASE_URL !== env.APP_DATABASE_URL, "is identical to DATABASE_URL; the app would run as the owner and bypass row level security.");
    advise("APP_DATABASE_URL", !/neondb_owner/.test(env.APP_DATABASE_URL), "looks like the owner role.");
  }
  need("UPSTASH_REDIS_REST_URL", !!(env.UPSTASH_REDIS_REST_URL ?? env.UPSTASH_REDIS_URL), "rate limiting needs Redis.");
  need("IMAGEKIT_PRIVATE_KEY", !!env.IMAGEKIT_PRIVATE_KEY, "uploads need ImageKit.");
  advise("NEXT_PUBLIC_PROD_API_ENDPOINT", !!env.NEXT_PUBLIC_PROD_API_ENDPOINT, "not set: invitation and password reset e-mails cannot contain links.");
  if (env.NEXT_PUBLIC_PROD_API_ENDPOINT) advise("NEXT_PUBLIC_PROD_API_ENDPOINT", env.NEXT_PUBLIC_PROD_API_ENDPOINT.startsWith("https://") || !isProd, "should be https in production.");
  advise("RESEND_TOKEN / QSTASH_TOKEN", !!env.RESEND_TOKEN && !!env.QSTASH_TOKEN, "not both set: no e-mail will be sent.");
  advise("EMAIL_FROM", !!env.EMAIL_FROM && !/resend\.dev/.test(env.EMAIL_FROM), "uses the Resend test sender; verify your own domain.");
  advise("QSTASH_CURRENT_SIGNING_KEY", !!env.QSTASH_CURRENT_SIGNING_KEY && !!env.QSTASH_NEXT_SIGNING_KEY, "not set: the onboarding workflow endpoint cannot verify signatures.");

  if (env.DATABASE_URL) {
    const owner = connect("DATABASE_URL");
    try {
      const journal = JSON.parse(fs.readFileSync("migrations/meta/_journal.json", "utf8")) as { entries: unknown[] };
      const applied = await owner.pool.query<{ n: number }>(`select count(*)::int as n from drizzle."__drizzle_migrations"`);
      const n = applied.rows[0]?.n ?? 0;
      need("migrations", n === journal.entries.length, `${n} applied but ${journal.entries.length} in the journal. Run npm run db:migrate.`);

      const role = await owner.pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>(`select rolsuper, rolbypassrls from pg_roles where rolname = 'ems_app'`);
      need("ems_app", role.rowCount === 1, "role does not exist. Run scripts/sql/create-app-role.sql.");
      if (role.rows[0]) need("ems_app", !role.rows[0].rolsuper && !role.rows[0].rolbypassrls, "has SUPERUSER or BYPASSRLS.");

      const plain = await owner.pool.query<{ n: number }>(`select count(*)::int as n from pg_tables where schemaname = 'public' and rowsecurity = false`);
      console.log(`Tables without row level security (expected: users, account_tokens, institutions is ENABLE only): ${plain.rows[0]?.n}`);
    } catch (e) {
      errors.push(`database: ${e instanceof Error ? e.message : e}`);
    } finally {
      await owner.pool.end();
    }
  }

  for (const w of warnings) console.warn(`WARN  ${w}`);
  for (const e of errors) console.error(`ERROR ${e}`);
  if (errors.length) {
    console.error(`\nPreflight FAILED (${errors.length} error(s)). Also run npm run db:verify-rls.`);
    process.exit(1);
  }
  console.log(`\nPreflight passed${warnings.length ? ` with ${warnings.length} warning(s)` : ""}. Now run npm run db:verify-rls.`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
