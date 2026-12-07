# Runbook: personal data requests

Applies to Zimbabwe's Cyber and Data Protection Act and to what each institution promises its families. Agree the details with each institution; this is how the system supports them.

## Who holds what
- The institution is responsible for its records (marks, attendance, fees, library). Platform operators act on its instructions.
- A person's **name, e-mail and password hash** live on their account, shared by every institution they belong to. Everything else is tied to one institution.

## "Give me my data" (subject access)
- Person themselves: Profile → **Download my data (JSON)**. Covers the institution they are currently using.
- On their behalf (a parent of a child, or someone who cannot sign in): administrator → **Data protection** → find the person → **Download JSON**. Verify who is asking first. Every download is written to the activity log.
- Contents: profile, library loans, classes, attendance, **published** results, fee charges and payments, and the relationship of any parent links. Unpublished marks and other people's names are left out.

## "Delete my data" (erasure)
1. The person can use Profile → **Delete my account**. It needs their password and the word DELETE, checks every institution first (nothing changes if one blocks it), erases their identifiers at each, and makes the account unusable. Their ID card image is removed from ImageKit.
2. An administrator can erase identifiers at one institution: **Data protection** → **Erase…** with a reason (kept in the activity log).
3. **Refused while:** fees are owed (settle or void them), library books are out, the person teaches a class (reassign), or they are the only administrator (appoint another).
4. **What is kept, on purpose:** marks, attendance and fee records stay as the institution's own educational and financial record. They no longer carry a usable ID number. If the law or the institution requires those to go as well, that is a separate decision by the institution; write it down before acting.
5. If the person cannot sign in and no administrator can reach the account (for example, they left a school that has since closed), erase the account itself as an operator: `npm run erase-user -- person@example.com` (dry run), then add `--apply`. It refuses while any active membership remains.
6. If an ID card image could not be removed automatically, the server log has `[imagekit] could not delete a file`. Remove it in the ImageKit Media Library.

## Retention
- Fee, results and attendance records: the period the institution is required to keep them (commonly 7 years for accounts). Do not shorten without the institution's written instruction.
- Password reset and invitation links: used or expired links older than 30 days, and answered or expired parent invitations older than 90 days, are deleted by `npm run purge -- --apply`. Run it monthly as the database owner (a dry run is the default).
- Backups contain erased data until they age out. Say so if asked, and apply the erasure again after any restore (see backup-restore.md).

## Known limits
- Exports cover the institution the person is signed in to. A person at two institutions downloads once from each.
- Erasure is not reversible. There is no "undo" and no soft delete of the account.
- Reads of personal data by staff (viewing a report card) are not logged; exports, erasures, role changes and invitations are.
