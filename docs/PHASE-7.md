# Phase 7: grade scale and report cards

- `institutions.grade_scale` (jsonb, NULL = default A80/B70/C60/D50/E40/U0). Shape enforced by the check `institutions_grade_scale_shape` and by `validateScale` (2..15 bands, one at 0, unique minimums and grades).
- `ems_app` gets a column-level UPDATE grant on `grade_scale` only; other institution columns stay protected.
- Admin edits the scale at `/admin/academics` (one band per line, e.g. `75 A`). Changes are audited as `grade_scale.updated`. Invalid stored data falls back to the default.
- Report card: `/my-report` (student's own), `/admin/reports/[membershipId]` (admin, any member). Published results and attendance only. Print or save as PDF through the browser; navigation is hidden in print.
- Results (`/my-grades`, gradebook) use the institution's scale.
