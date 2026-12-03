# Phase 8: timetable

- Table `timetable_slots` (migration 0007): class, weekday 1..7, start/end time, optional room. RLS like every tenant table; composite FK keeps the class inside the institution; CHECKs for weekday and time order; unique (class, weekday, start). `ems_app` may DELETE here only (schedule data, audited).
- `addSlot` refuses overlaps within one academic year for the same class, the same teacher, or the same room (case-insensitive). Back-to-back sessions are allowed. It runs under a per-institution advisory lock so concurrent saves cannot both pass.
- Admin manages sessions on `/admin/classes/[id]`. Everyone sees `/timetable` (their classes for the current year; teachers also see the classes they teach).
- Audit: `timetable.slot_added`, `timetable.slot_removed`.
- Known limits: reassigning a class's teacher does not re-check existing sessions for clashes; student-level clashes (two classes at once) are not checked.
