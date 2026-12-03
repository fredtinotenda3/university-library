# Development test accounts

`npm run seed:dev` creates one account per role in an institution and writes the
credentials to `dev-users.local.txt` (git-ignored). Development only.

| Email (all `@eduvault.test`) | Role | Status |
|---|---|---|
| admin2 | Administrator | approved |
| teacher1, teacher2 | Teacher | approved |
| librarian | Librarian | approved |
| student1 to student4 | Member | approved |
| pending1 | Member | pending (to test approvals) |

```
npm run seed:dev                          # institution "eduvault"
npm run seed:dev -- eduvault --sample     # + year 2026, MATH101, class Form 1A, teacher1 assigned, students 1-4 enrolled
npm run seed:dev -- harare-high           # the same accounts in another institution (tests the switcher)
npm run seed:dev -- eduvault --reset      # new random passwords
```

- Re-running is safe: existing accounts and passwords are kept.
- Only `@eduvault.test` addresses are ever touched, and `NODE_ENV=production` is refused.
- Passwords are random (18 chars, CSPRNG) and bcrypt-hashed; they exist in plain text only in `dev-users.local.txt`.
- The same account in two institutions is one person with two memberships, which is exactly what the institution switcher is for.
