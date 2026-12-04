# Runbook: deploying

## Every deploy
1. `npm run typecheck && npm test && npm run lint` must be green (CI runs the same).
2. Take a restore point (see backup-restore.md) before any release that includes a migration.
3. `npm run db:migrate` with the **owner** connection (`DATABASE_URL`). Migrations are forward-only; read the SQL of each new file first.
4. `npm run preflight` then `npm run db:verify-rls`. Both must pass.
5. Deploy the application (it uses `APP_DATABASE_URL`, the restricted `ems_app` role).
6. Smoke test: `GET /api/health` returns `{"status":"ok"}`, `GET /api/health/ready` returns `{"status":"ready"}`, sign in, open `/my-classes`, open `/admin`.

## Migration order and failure
- Apply migrations **before** the new code starts serving: new code expects the new tables and grants.
- If a migration fails half way, Drizzle records nothing for it. Fix forward on a copy first; never edit a migration that has run anywhere.
- To roll back application code only: redeploy the previous build. The schema stays ahead of it, which is safe because migrations are additive. A schema rollback means restoring from the restore point.

## Environment
- `AUTH_SECRET` at least 32 random characters. Rotating it signs everyone out.
- `NEXT_PUBLIC_PROD_API_ENDPOINT` must be the public https address. Invitation and password-reset links are built from it only (never from the request), so it must be correct.
- Mail needs `QSTASH_TOKEN`, `RESEND_TOKEN` and a verified `EMAIL_FROM` domain.

## Monitoring (set up once)
- Uptime check on `/api/health` (alert after 2 failures) and `/api/health/ready` (alert after 3).
- Alert on 5xx rate and on log lines starting `[rate-limit]` (Redis down: limiter fails open), `[email]` and `[health]`.
- Neon: alert on storage and compute limits.
