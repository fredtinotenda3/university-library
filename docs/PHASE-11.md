# Phase 11: parent and guardian portal

- Table `guardian_links` (migration 0010): an active, read-only link from a guardian's membership to a student's membership, with relationship (mother, father, guardian, other). Composite FKs keep both inside one institution; CHECKs forbid self-links and unknown relationships; a partial unique index allows one active link per pair. Links are revoked, never edited or deleted (`ems_app` may only set `revoked_at/by`).
- Administrators manage links at `/admin/guardians` (permission `academics:manage`). Both people must be approved; max 20 students per guardian. Link and unlink are audited.
- Guardians (ordinary members) get `/family`: per child an overview (classes with attendance, timetable, fee balances), the printable report card (published results only) and the fee statement.
- Authorisation is application-level: every read goes through `assertGuardianOf`, and a student who is not theirs gives the same 404 as one that does not exist. RLS still isolates institutions; it cannot express guardian-student scope.
- A child who stops being an approved member disappears from the guardian's list. Revocation is immediate.
- "My Family" appears in the main nav only when the person has linked students.
- Not included: guardian notices or messaging, guardians paying fees online, a separate guardian role or sign-up flow, access logs of what a guardian viewed.
