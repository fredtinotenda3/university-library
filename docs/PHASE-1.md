# Milestone 1: hardening and tenancy base

What changed and why, in the order you will notice it.

## Security
- Next.js 15.1.2 -> 15.5.29 and React 19.0.0 -> 19.3.x. The old versions are affected by the critical React Server Components remote code execution flaw (CVE-2025-55182, "React2Shell"; fixed in Next 15.5.7+ / React 19.0.1+).
- `/admin` mutations had no authorisation: any visitor could call the create-book action. All actions now go through `runAction()` (authenticate, authorise against the DB, rate-limit, safe errors).
- Roles are read from the database per request, not stored in the token.
- ID cards upload as private files and are shown to staff through 5-minute signed links.
- E-mail HTML is escaped; the sender address is configurable (was hard-coded to another company).
- Security headers, build no longer ignores type/lint errors, secrets patterns in `.gitignore`.

## Correctness
- Borrowing is atomic (no over-lending), one active loan per title, per-institution loan limit and period, overdue block, audit trail.
- Returns restore stock exactly once.
- Upload route mismatch fixed (`/api/auth/imagekit` did not exist).
- Student numbers accept letters (were forced to numbers).

## Multi-institution
- `institutions`, `memberships`, `audit_logs`; `institution_id` on books and loans; row level security. See `docs/adr/0001-multi-institution-tenancy.md`.
- Existing data is adopted by an institution with slug `default`. Rename it after migrating.

## UX
- Catalogue with search, category and availability filters, server-side pagination (works without JavaScript, light on bandwidth).
- Borrow button explains *why* it is unavailable. Profile shows real loans with days left / overdue.
- Admin: overview, books (create/edit), members, account requests (ID review), loans (record returns).
- Skip link, labelled controls, focus rings, live regions, accessible tables.

## Applying it (Windows cmd, from the project folder)
```
del database\drizzle.ts database\redis.ts lib\actions\book.ts lib\ratelimit.ts
rmdir /s /q lib\admin
npm install
npm run db:migrate
```
Then create the restricted role (`scripts\sql\create-app-role.sql`, run once in the Neon SQL editor), set `APP_DATABASE_URL`, and run:
```
npm run db:verify-rls
npm run typecheck
npm test
npm run dev
```
Fresh database only: sign up, then `npm run admin:promote -- you@example.com`.
