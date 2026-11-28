# Runbook: row level security and the application role

## One-time setup (per environment)
1. `npm run db:migrate` (owner connection, `DATABASE_URL`).
2. Edit `scripts/sql/create-app-role.sql`, replace the password with a generated one, run it as the owner (Neon SQL editor or `psql`).
3. Put the `ems_app` connection string in `APP_DATABASE_URL` (use the pooled host).
4. `npm run db:verify-rls`. It must print "RLS verification passed".

## Adding a tenant-owned table
1. Add `institution_id uuid not null references institutions(id)`.
2. `ENABLE` and `FORCE ROW LEVEL SECURITY`, add the `tenant_isolation` policy (copy from migration 0001_tenancy_and_hardening).
3. `GRANT` only the privileges the app needs to `ems_app`.
4. Add a case to `tests/db/rls.test.ts`.

## Symptoms
- "permission denied for table X": a new table was not granted to `ems_app`.
- Pages show no data after deploy: the query ran outside `withTenant`, or `APP_DATABASE_URL` points at the wrong database.
- Tenants can see each other: `APP_DATABASE_URL` is the owner connection. Stop and fix immediately.

## Rotating the app password
`ALTER ROLE ems_app PASSWORD '...';` then update `APP_DATABASE_URL` and redeploy.
