# ADR 0001: Shared-schema multi-institution tenancy with row level security

Status: accepted (Milestone 1)

## Context
The product must serve many schools, colleges and universities from one deployment, without any institution seeing another's data, and without a rewrite of the existing single-tenant library.

## Decision
- One database, one schema. Every tenant-owned table carries `institution_id`.
- A person (`users`) is global. Their relationship to an institution is a `memberships` row that owns role, approval status, institution-issued number and verification document. One person can belong to several institutions.
- Isolation is enforced by the database, not by remembering a `WHERE` clause: PostgreSQL row level security (`ENABLE` + `FORCE`) with policies keyed on the transaction-local settings `app.institution_id` and `app.user_id`. With no setting, policies match nothing (fail closed).
- All tenant access goes through `withTenant()` (`platform/db/tenant.ts`), which opens a transaction and sets the context with `set_config(..., true)`.
- The app connects as a non-owner role without `BYPASSRLS` (`ems_app`). Neon's default owner has `BYPASSRLS`, so connecting as the owner would silently disable isolation. `npm run db:verify-rls` proves it.
- Composite foreign key `(institution_id, book_id)` makes cross-tenant loans impossible even for a privileged writer.
- Authorisation is role-based per membership (`platform/auth/permissions.ts`) and re-read from the database per request; the JWT never carries a role.

## Alternatives rejected
- Schema-per-tenant / database-per-tenant: operationally heavy for hundreds of small schools, and migrations multiply by tenant count. Revisit for very large institutions.
- Application-only filtering: one forgotten `WHERE` is a data breach.

## Consequences
- Every request touching tenant data uses one transaction (one pooled connection). The Neon WebSocket pool replaces the HTTP driver, which cannot run transactions.
- Platform-level operations (creating institutions) run with the owner role through scripts until a super-admin console exists.
- Legacy `users.role/status/university_id/university_card` remain until a later "contract" migration drops them.
