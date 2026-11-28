# Milestone 2: dependency security, institution settings, activity log, registration links

## Dependency security (done first)
| Package | Change | Why |
|---|---|---|
| `next-auth` | beta.30 -> beta.32 | Critical: configuration errors could make auth checks fail open (GHSA-8fpg-xm3f-6cx3), plus `@auth/core` fixes. |
| `drizzle-orm` | 0.38 -> 0.45.4 | High: SQL injection through improperly escaped identifiers (GHSA-gpj5-g38j-94v9). |
| `drizzle-kit` | 0.30 -> 0.31 | Matches the ORM. |
| `@upstash/workflow` / `@upstash/qstash` | 0.2 -> 1.x / 2.13 | Removes the whole `ai` / `@ai-sdk/*` / `jsondiffpatch` dependency chain (high advisories). |

drizzle 0.45 wraps driver errors (`DrizzleQueryError`, original on `.cause`). Production code already read `.cause` (`platform/db/tenant.ts`); only tests that matched message text changed (`expectDbError`).

The onboarding webhook now verifies the QStash signature itself and answers 401 for a missing or forged one.

Remaining advisories and why they are not forced: see `docs/SECURITY-ADVISORIES.md`.

## Institution settings (`/admin/settings`, administrators only)
Name, type, time zone, loan period, books per member. Changes are audited field by field. The page also shows the institution's registration link.

Database (`migrations/0002_institution_settings.sql`):
- RLS on `institutions`: everyone may read (sign-up resolves a slug before any tenant exists); a request may update **only its own row**.
- Column-level grant: the app role can update the five settings columns only. It cannot change `slug`, `is_active`, insert or delete institutions.

## Activity log (`/admin/audit`, administrators only)
Searchable, paginated view of `audit_logs` for the institution, newest first, shown in the institution's time zone.

## Registration links
`/join/<slug>` registers a person into that institution (`/sign-up` still uses `DEFAULT_INSTITUTION_SLUG`). Unknown and closed institutions both answer 404.

## Creating another institution (operator, not web)
```
npm run institution:create -- harare-high "Harare High School" HIGH_SCHOOL
```
Then the first administrator registers at `/join/harare-high` and you run `npm run admin:promote -- their@email.com harare-high`.

## Known limits (next milestone)
- One sign-in lands in one institution (oldest approved membership). An institution switcher and "join a second institution with an existing account" are not built yet; registering an existing email at another institution returns "email taken".
- `users` is global (no RLS) by design; tenant queries reach it only through joins from tenant-scoped tables.

## Applying (Windows cmd, project folder)
```
npm install
npm run db:migrate
npm run db:verify-rls
npm run typecheck
npm test
npm run dev
```
