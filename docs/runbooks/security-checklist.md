# Security review checklist

Re-run before launch, before onboarding a new institution, and after any change to authentication, tenancy or money.

## Tenancy
- [ ] `APP_DATABASE_URL` is the `ems_app` role; `npm run db:verify-rls` passes.
- [ ] Every table with an `institution_id` has ENABLE + FORCE row level security and a `tenant_isolation` policy (`verify-rls` lists the tables; a new table must be added to its list).
- [ ] New grants are column-level where only some columns may change (archive, revoke, void).
- [ ] Anything scoped finer than the institution (guardians, teachers' classes) is checked in the service layer and tested with a "someone else's record" case.

## Authentication
- [ ] Sign-in, sign-up and reset are rate limited per address and per account.
- [ ] Reset and invitation links: random 256-bit secret, only the hash stored, single use, expire (1 h / 7 days), built from `NEXT_PUBLIC_PROD_API_ENDPOINT` only.
- [ ] "Forgot password" gives the same answer whether or not the account exists.
- [ ] Invited accounts have an unusable password until the person sets one.
- [ ] Bulk import cannot grant ADMIN or LIBRARIAN.
- [ ] Parent invitations: hashed single-use link, only the invited address can accept, nothing is shared until acceptance.
- [ ] The bursar role has no access to members, library, academics, the activity log or settings (see the permission tests).

## Data
- [ ] Money, marks, attendance, notices and guardian links are append-only (void/archive/revoke) and audited.
- [ ] Uploaded ID photos are private files. Retention period agreed with each institution.
- [ ] Data protection procedure agreed with each institution (docs/runbooks/data-protection.md): who answers data requests, retention periods, who runs the monthly `npm run purge`.

## Platform
- [ ] HTTPS only (HSTS set), `frame-ancestors 'none'`, no `X-Powered-By`.
- [ ] Dependencies: `npm audit --omit=dev` reviewed; see SECURITY-ADVISORIES.md.
- [ ] Uptime and error alerts exist and someone is on the hook for them.
- [ ] A restore drill was done in the last quarter.

## Known gaps (accepted for now)
- No full Content-Security-Policy for scripts (Next.js inline scripts need nonces; planned).
- The rate limiter fails open if Redis is unreachable.
- Reads of personal data (for example a guardian viewing a report) are not logged.
