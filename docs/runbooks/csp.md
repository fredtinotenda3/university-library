# Content-Security-Policy rollout

The app ships a **Report-Only** policy (default-src 'self'; images from ImageKit/placeholder hosts; connect to ImageKit upload). Nothing is blocked; the browser console lists would-be violations.

1. Deploy, sign in as each role, click through every page (books, loans, fees, reports, imports, profile, invitations).
2. Open DevTools > Console. Note any "Content-Security-Policy-Report-Only" messages. Add the legitimate host to `contentPolicy` in `next.config.ts`.
3. When a full click-through is clean, set `CSP_ENFORCE=1` in production and redeploy. The policy then merges into the enforced header.
4. If something breaks, unset `CSP_ENFORCE` and redeploy (instant rollback).

Known gap: script-src keeps `'unsafe-inline'` (Next.js bootstrap). A nonce-based policy is a later step.
