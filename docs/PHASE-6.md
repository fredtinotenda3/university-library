# Phase 6: assessments, marks and results

## What it adds
- **Assessments** per class (test, exam, assignment) with a maximum score, a weight and an optional date. `/teach/classes/<id>/grades` lists them, creates new ones and shows the class gradebook (every student, every assessment, weighted overall and grade).
- **Mark entry** at `/teach/assessments/<id>`: one number per student, blank means "no mark", out-of-range values are flagged before saving.
- **Publishing**: marks are hidden from students until the teacher publishes the assessment; it can be hidden again.
- **Student results** at `/my-grades`: only PUBLISHED assessments, per class, with the weighted result and grade.

## Rules (all tested)
- Teachers grade only their own classes; administrators any class. Only currently enrolled people can be marked.
- A score must be 0..max. Enforced in the service AND by a database trigger (`marks_score_within_max`), so no other writer can exceed the maximum.
- Weighted result = sum(score/max x weight) / sum(weight) over MARKED assessments only. Unmarked assessments are ignored, never counted as zero. A genuine 0 counts.
- Default grade scale (`DEFAULT_GRADE_SCALE`): A 80+, B 70+, C 60+, D 50+, E 40+, U below. The grade is computed from the percentage as displayed (rounded to 1 decimal).
- Withdrawn students leave the gradebook and their report; the mark rows are kept.
- Audit events: `assessment.created`, `marks.recorded`, `assessment.published` / `unpublished`.

## Database
`assessments` and `marks`: RLS enabled and forced (`tenant_isolation`), composite foreign keys keep references inside one institution, CHECKs on max score (0..1000], weight (1..100) and non-negative scores, unique `(class, title)` and `(assessment, person)`. `ems_app` gets SELECT/INSERT/UPDATE, no DELETE.

## Deploy
`npm run db:migrate` (0005), `npm run db:verify-rls`, `npm run typecheck`, `npm test`.

## Known limits / next
- Visibility of unpublished marks to students is enforced in the application (the report query), not by a row policy; RLS isolates institutions, not people within one. A per-person policy would be a hardening step.
- The grade scale is a code constant. Per-institution scales (and ZIMSEC-style bands) are a natural next step.
- No terms/report-card PDF, no class ranking, no parent access yet.
