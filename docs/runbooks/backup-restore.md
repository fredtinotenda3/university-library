# Runbook: backups and restore

Everything of value is in Postgres (Neon) plus uploaded images in ImageKit. Redis holds only rate-limit counters and can be lost safely.

## What protects the data
- Neon point-in-time recovery. The restore window depends on the plan; **check yours** and write it here: ______ days.
- Before each migration, take a named restore point (a Neon branch or a `pg_dump`).
- ImageKit keeps uploaded ID photos; they are not in the database. Export them if the retention rules require it.

## Logical backup (independent of Neon)
```
pg_dump "$DATABASE_URL" --format=custom --no-owner --file=ems-YYYY-MM-DD.dump
```
Store it encrypted, away from the database account. It contains personal data and password hashes.

## Restore drill (do this once now, then every quarter)
1. Create a new empty Neon branch/database.
2. `pg_restore --no-owner --dbname "<new owner url>" ems-YYYY-MM-DD.dump` (or restore the branch to a timestamp).
3. Run `scripts/sql/create-app-role.sql` on it (grants are not part of the dump with `--no-owner`).
4. Point a staging copy of the app at it (`DATABASE_URL`, `APP_DATABASE_URL`) and run `npm run preflight` and `npm run db:verify-rls`.
5. Sign in and open a class, a report card and a fee statement. Record the time it took: that is your real recovery time.
6. Delete the drill database.

## Recovering from a bad change
- Wrong data written by the application: money records and notices are append-only and voided/archived, so correct them in the app, not in SQL.
- Bad migration: restore to the restore point taken before it, then deploy the previous build.
- Never run ad-hoc UPDATE or DELETE as the owner without a restore point. Anything done that way bypasses the audit log; write down what was done and why.
