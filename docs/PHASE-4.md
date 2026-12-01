# Phase 4: academic core

## What it adds
- **Academic years** (one "current" per institution, enforced by a partial unique index), **subjects** (unique code per institution), **classes** (teaching group in a year, optional subject, teacher and capacity) and **enrolments** (history kept: withdrawing sets WITHDRAWN, re-enrolling reactivates the row).
- Admin pages: `/admin/academics` (years, subjects), `/admin/classes` (list, create, filter by year), `/admin/classes/<id>` (teacher, capacity, roster, enrol, withdraw).
- Member page: `/my-classes` (classes you study in, and classes you teach).
- Audit events for every change (`academic_year.created`, `class.created`, `enrolment.created`, ...), visible in the activity log.

## Security model
- Four new tables, each ENABLE + FORCE row level security with the same `tenant_isolation` policy as the library tables.
- Composite foreign keys `(institution_id, x_id)` make cross-institution references impossible at the database level (tested as the table owner too). `memberships` gains a unique `(institution_id, id)` as their target.
- `ems_app` gets SELECT/INSERT/UPDATE only: **no DELETE**. History is kept; mistakes are edited.
- Permissions: `academics:read` for approved members; `academics:manage` for ADMIN only. A teacher is any approved member (no new role yet), so teachers see their classes but cannot manage them.
- Enrolment locks the class row (`FOR UPDATE`) before checking capacity, so concurrent enrolments cannot overfill a class.

## Deploy
1. Copy the files, then `npm run db:migrate` (migration `0003_academic_core`, a journal timestamp later than 0002).
2. `npm run db:verify-rls` (now covers the four new tables). If the app role already exists, the migration grants itself; re-running `scripts/sql/create-app-role.sql` is safe.
3. `npm run typecheck`, `npm test`.

## Known limits / next
- No TEACHER role, so teachers cannot yet manage their own roster or take attendance. The natural next step is a `TEACHER` membership role (enum migration) with `attendance:*` and `grades:*` permissions.
- No delete or rename of years/subjects/classes from the UI.
- Member lists in pickers are capped at 1000 people; a searchable picker is needed for very large institutions.
