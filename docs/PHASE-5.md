# Phase 5: teacher role and attendance

## What it adds
- **TEACHER membership role** (enum value added by migration `0004`). Teachers get `classes:teach` and `attendance:record`; they do not get `admin:access`, so they never see the admin area or library management. Administrators hold both permissions too.
- **Attendance**: `/teach` lists the classes assigned to you; `/teach/classes/<id>?date=` is the daily sheet (Present / Absent / Late / Excused + note), with per-student totals. Saving is an upsert, so correcting a day just re-saves it (one row per class, person and date).
- Students see their own attendance rate per class on `/my-classes`.
- Administrators can open any class sheet from the class page ("Take attendance").
- Assign a teacher: Members, change role to Teacher; then Classes, open the class, pick the teacher.

## Rules enforced in the service layer (and tested)
- A teacher can only mark classes where they are the assigned teacher; administrators can mark any class.
- Only people currently enrolled can be marked; duplicates in one save are rejected.
- No future dates. Teachers can change marks for the last 14 days (`TEACHER_EDIT_WINDOW_DAYS`); older corrections need an administrator. "Today" is the institution's local date.
- Rate = (present + late) / (present + late + absent); excused days are neutral; no marks means no rate.
- Every save writes an `attendance.recorded` audit entry with the counts.

## Database
- `attendance_records`: RLS enabled and forced (`tenant_isolation`), composite foreign keys to `classes` and `memberships`, unique `(class, member, date)`, SELECT/INSERT/UPDATE only for `ems_app` (no DELETE).
- The migration only ADDS the enum value; it never uses it (Postgres forbids that in the same transaction).

## Deploy
`npm run db:migrate`, `npm run db:verify-rls`, `npm run typecheck`, `npm test`.

## Known limits / next
- Attendance is per class per day (no periods/timetable yet).
- Teachers cannot yet enrol students; that stays an administrator task.
- Next candidates: exams and grades (assessments, marks, report cards), or fees.
