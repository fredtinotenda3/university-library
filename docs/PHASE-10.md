# Phase 10: notices (announcements)

- Tables `announcements` and `announcement_reads` (migration 0009), RLS like every tenant table. Composite FKs keep class and author inside the institution.
- A notice goes to everyone (`class_id` NULL, administrators only) or to one class (the class's teacher or an administrator). Class notices are visible to actively enrolled students, the class teacher and administrators; a withdrawn student stops seeing them.
- Notices are never edited or deleted. The app role has INSERT only plus a column-level UPDATE on `archived_at/archived_by`. Authors archive their own; administrators archive any.
- Content is plain text (1..5000 chars, enforced by CHECK and zod) and rendered escaped.
- Read tracking per member (insert-only); "Notices (n)" badge in the main nav (best effort: a failed count never breaks the page). Mark all as read on `/announcements`.
- Permission `announcements:post` (TEACHER, ADMIN). Posting and archiving are audited. Mutations go through the existing rate limiter.
- Not included: email/push delivery, attachments, scheduled or expiring notices, per-notice read receipts for authors.
