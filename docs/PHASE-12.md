# Phase 12: bulk import, account e-mails, production hardening

## Bulk import (`/admin/import`, permission `members:manage`)
- CSV with `full_name,email,member_number` and optional `role` (MEMBER or TEACHER only). Max 500 rows / 200 KB.
- "Check file" validates every line against the database and writes nothing; "Import" re-checks and is **all or nothing**.
- New people get an account with an unusable placeholder password and an invitation link. People who already have an account are added to this institution, keeping their own name and password. Existing members are skipped, so a re-run is safe.
- Imported members are APPROVED immediately. Audit: `members.imported`.

## Account links and e-mail
- `account_tokens` (migration 0011): INVITE (7 days) and RESET (1 hour). Only a SHA-256 hash is stored, single use, consumed by one atomic UPDATE; using one link retires the person's other open links. The app role may only set `used_at`.
- `/forgot-password` always answers the same, rate limited per address and per account. `/reset-password` serves both invitations and resets.
- Links are built only from `NEXT_PUBLIC_PROD_API_ENDPOINT`. In development, with no mail service, the link is printed to the server console.
- `auth.ts` now compares against a dummy hash for placeholder passwords so timing does not reveal invited accounts.
- Mail goes through the existing QStash + Resend queue. Notices and fee-reminder e-mails are not included.

## Production hardening
- `/api/health` (liveness) and `/api/health/ready` (database check) reveal nothing; they are public so uptime monitors can reach them.
- `npm run preflight` checks environment, migrations applied, the `ems_app` role. Run it with `db:verify-rls` on every deploy.
- Extra headers: `frame-ancestors 'none'`, `base-uri`, `form-action`, `object-src` CSP directives and COOP. A full script CSP is deferred (needs nonces).
- Runbooks: `docs/runbooks/deployment.md`, `backup-restore.md`, `incident-response.md`, `security-checklist.md`. The restore drill and monitoring setup are for you to perform; they cannot be done from code.
