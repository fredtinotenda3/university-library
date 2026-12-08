# Milestone 15 - Create, edit and delete everywhere; scrolling sidebar; reports with charts

## Create / edit / delete by page
| Page | Create | Edit | Delete / remove |
|---|---|---|---|
| Members | + Add a member (e-mails an invitation), CSV import | name, ID number, role | Deactivate / Reactivate; Erase (Data protection) |
| Books | Add a book | Edit | Delete (only if never borrowed; otherwise set copies to 0) |
| Academics: years | Add | name, dates | Delete (only with no classes) |
| Academics: subjects | Add | code, name | Delete (only if no class uses it) |
| Classes | Create | name, subject, teacher, capacity | Delete (only when empty: no enrolments, assessments, attendance or notices) |
| Class timetable | Add session | day, times, room (clash checks apply) | Remove |
| Assessments (teaching) | Create | title, type, max, weight, date (max cannot go below a recorded mark) | Delete (only with no marks) |
| Notices | Post (optionally by e-mail) | title and text (author or admin) | Archive |
| Parents and guardians | Link, invite | relationship | Remove link / invitation |
| Fees | Charge, bill a class, record payment | - | Void (a ledger is corrected by voiding, never by editing or deleting) |

## Rules
- A used record can never be deleted: the application checks and says why in plain words, and composite foreign keys refuse it in the database anyway. Migration 0014 grants DELETE only on `academic_years`, `subjects`, `classes`, `assessments`, `books`; UPDATE on `announcements(title, body)` and `guardian_links(relationship)`.
- A person's name belongs to the account, which may serve several institutions. Changing it from one institution is refused when the person belongs to more than one (the check looks at the person's own memberships through the `self_read` policy and then restores the administrator's identity).
- Deactivating sets the membership to REJECTED (sign-in to that institution stops, nothing is deleted); you cannot deactivate yourself or the last administrator.
- Editing a timetable session removes and re-adds it in one transaction, so every clash rule applies and a refusal leaves the old session as it was.
- Edits and deletes are audited (`*.updated`, `*.deleted`, `member.deactivated`...).

## Sidebar
The link list scrolls inside the sidebar (the user card stays pinned) so a long menu no longer jams page scrolling.

## Reports (`/admin/insights`)
Charts are plain SVG/HTML (no extra libraries, no client JavaScript); every figure is also printed as text.
- People: donut by role; places filled per class.
- Attendance: daily rate line; outcome donut; rate per class. Rate = (present + late) / (present + late + absent); excused sessions are left out; days with nothing counted are not drawn as zero.
- Results: weighted average per class and grade spread, current academic year, only students with at least one mark.
- Fees (per currency): paid / not yet due / overdue donut with collection rate; payments received per month.
- Library: loans per month, on loan, overdue, most borrowed.

## Run
`npm run db:migrate` (applies 0014), then `npm run db:verify-rls`. If you use `scripts/sql/create-app-role.sql` on a fresh database it already contains the new grants.
