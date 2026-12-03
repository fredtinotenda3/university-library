# Phase 9: fees

- Tables `fee_charges` and `fee_payments` (migration 0008). Money is integer cents (`lib/money.ts`), currencies USD and ZWG, kept separate: balances are never summed across currencies.
- Append-only ledger: `ems_app` has no DELETE, and a trigger (`fee_rows_immutable`) allows only a single void (`voided_at/by/reason`) per row. Mistakes are voided with a reason and re-issued; voided rows stay visible, struck through.
- Receipt numbers run 1, 2, 3 per institution (assigned under an advisory lock, unique constraint as backstop; never reused after a void).
- Billing a class charges all active students once. Re-running only charges new students. A voided charge can be re-billed.
- Permission `fees:manage` (ADMIN only). Members see only their own statement at `/my-fees`.
- Admin: `/admin/fees` (search, outstanding balances, charge a class), `/admin/fees/[membershipId]` (statement, charge, record payment, void), `/admin/fees/receipts/[id]` (printable receipt).
- Audit: fees.class_billed, fees.charged, fees.payment_recorded, fees.charge_voided, fees.payment_voided.
- Not included: online payment gateways, instalment plans, discounts, a bursar role, exports.
