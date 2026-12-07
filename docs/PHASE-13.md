# Phase 13: bursar, parent invitations, data protection, reports

## Bursar role and fee exports (migration 0012)
- New role **BURSAR** (assigned on the Members page). It can run the fees office (charge, record payments, void), download fee exports, and see the finance part of Reports. It has `admin:access` but no access to members, library, classes, the activity log or settings. The admin sidebar now hides every link the person cannot use.
- `/admin/fees` has "Download for your accountant": **balances**, **payments received**, **fees charged**, optional date range. CSV with a BOM, CRLF, one currency per row, voided entries marked and never counted. Cells that could run as spreadsheet formulas are neutralised. Up to 20,000 rows. Every download is audited (`fees.exported`).

## Parent invitations
- Administrator → Parents → "Invite a parent or guardian by e-mail" (student, e-mail, relationship, name if the person has no account).
- A new parent gets an account with an unusable password; the e-mail link first lets them choose a password, then continues to the invitation. An existing account just gets the accept link.
- `guardian_invites` (RLS, hash only, 14 days, single use, claimed by one atomic UPDATE). Only the signed-in person whose e-mail matches can accept; someone else sees nothing about the invitation. Accepting creates the link and a membership if needed, and switches the session to that institution. Max 10 open invitations per student; a new invite for the same address replaces the old one.
- The app role can only set `accepted_at`, `accepted_by`, `revoked_at`.

## Data protection
- Profile: **Download my data**, **Delete my account**. Administrator → **Data protection**: download one person's data, erase their identifiers at this institution. Rules, blockers and what is kept: docs/runbooks/data-protection.md.
- Scripts (owner connection): `npm run purge` (expired links and invitations, dry run by default) and `npm run erase-user -- <email>` (account-level erasure when the person cannot do it).

## Reports (`/admin/insights`, `reports:read`)
- People by role, awaiting approval, members not in any class, class fill against capacity.
- Attendance, last 30 days: overall and per class (late counts as attended, excused is left out).
- Fees per currency: charged, paid, outstanding, overdue (the part of a balance that belongs to charges past their due date), collection rate, payments per month for 6 months.
- A bursar sees the fees part; an administrator sees everything.

## Not done
- Fee reminder and notice e-mails, student ID photos in reports, per-class mark analytics.
- Reports are computed on request (no caching). Fine for hundreds of classes; revisit before very large institutions.
