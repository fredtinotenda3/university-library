# Milestone 14 - Notices by e-mail, fee reminders, CSP, scheduled purge

- **Notice e-mail**: optional "Also send by e-mail" on posting. Sent after the notice is saved; a mail failure never undoes it. Audience: institution-wide = approved members; class = enrolled students, their linked parents, the class teacher. Author and deleted accounts excluded. Cap 1,000 recipients.
- **Fee reminders** (`fees:manage`): `/admin/fees` shows who can be reminded; two buttons (overdue only / everyone who owes). Per-person per-currency balances (voided money ignored); recipients = the person + active linked parents. 7-day cool-down per person recorded in append-only `fee_reminders` (migration 0013); claim happens under an advisory lock BEFORE sending, so double clicks cannot double-send. Mail config is checked before claiming. A mail that fails to queue still counts toward the cool-down (stated in the result).
- **CSP**: Report-Only content policy, `CSP_ENFORCE=1` to enforce (docs/runbooks/csp.md).
- **Purge**: `.github/workflows/purge.yml` runs `npm run purge -- --apply` monthly (needs repo secret `DATABASE_URL`, owner URL).
- ActionForm toasts `{ message }` returned by an action.
- Tests use a `server-only` stub (vitest alias).

Limits: concurrency tests run on one PGlite connection; guardian scope is app-level; no per-recipient delivery tracking (QStash/Resend dashboards hold that).
