# Runbook: incidents

## Severity
- **SEV1**: tenants can see each other's data, sign-in is bypassed, or money records are wrong. Act immediately.
- **SEV2**: the site or one major feature is down.
- **SEV3**: degraded or cosmetic.

## First 15 minutes
1. Say who is incident lead and where updates are posted.
2. Check `/api/health` and `/api/health/ready`, the host's status page, Neon status, Upstash status.
3. Check what changed: last deploy, last migration, last environment edit.
4. If a bad deploy: redeploy the previous build. If data exposure is possible: take the site down first, investigate second.

## Tenant isolation suspected (SEV1)
1. Take the app offline (maintenance page or pause the deployment).
2. Run `npm run db:verify-rls`. If it fails, `APP_DATABASE_URL` is probably the owner role: fix the variable, redeploy, run it again.
3. Use the audit log (`/admin/audit`, or SQL on `audit_logs`) to find what was accessed or changed. Reads are not logged; writes are.
4. Tell the affected institutions. Keep the facts: what, when, how many people, what was done.

## Compromised account
- Staff: change their role down (Members page), ask them to reset the password (Forgot password), review their audit entries.
- Everyone: rotate `AUTH_SECRET` to sign all sessions out.
- A leaked database credential: `ALTER ROLE ems_app PASSWORD '...'`, update `APP_DATABASE_URL`, redeploy.

## After
Write a short blameless note: timeline, cause, what detected it, what changes prevent a repeat. Add a test or a check where possible.
