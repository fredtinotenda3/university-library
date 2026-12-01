# Phase 3: one account, many institutions

## What changed
- **Switcher**: people with 2+ institutions get a select in the member header and admin sidebar. Choosing one calls `switchInstitutionAction`, which verifies the membership in the database and then updates the JWT (`unstable_update`). Hidden for single-institution users; works without JavaScript.
- **Join with an existing account**: `/join/<slug>` now adapts. Signed out: sign-up form, plus "Sign in" that returns to the same link. Signed in and not a member: ID number + ID upload, creating a PENDING membership (audited as `member.requested`). Already a member: status plus a switch button.
- **Safe `callbackUrl`**: after sign-in the user returns where they were going. `lib/redirects.ts` accepts only same-site paths (rejects `//`, backslashes, control chars, other hosts, auth pages).
- The signed-in redirect moved from `(auth)/layout.tsx` into the sign-in/sign-up pages (`platform/auth/guest.ts`), so signed-in users can reach `/join/<slug>`.

## Security notes
- The institution id in the JWT is a hint only. `getAuthContext` re-validates it against the user's membership on every request, so a forged `update()` from the client grants nothing. The session-update handler also rejects non-UUID values.
- Switching and requesting use `runUserAction` (authenticated + rate-limited, no per-institution permission, since the person may not belong yet).
- A person can hold at most 10 memberships. Rejected memberships and inactive institutions are hidden from the switcher.
- No schema change and no migration in this phase.

## Known limits
- A PENDING institution appears in the switcher; its pages show the pending state.
- Removing a stale `Join` form file: `app/(auth)/join/[slug]/JoinForm.tsx` is deleted (replaced by `components/auth/*`).

## Verify
`npm run typecheck`, `npm test` (103 tests), then manually: create a second institution (`npm run institution:create`), sign in as an existing user, open `/join/<slug>`, request, switch.
