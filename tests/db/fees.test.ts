import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, feeCharges, feePayments, memberships } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol, withdraw } from "@/modules/academics/service";
import { billClass, chargeMember, getReceipt, outstanding, recordPayment, statement, voidCharge, voidPayment } from "@/modules/fees/service";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
type W = { institutionId: string; userId: string };
let admin: W, adminB: W;
let alice: { membershipId: string }, bob: { membershipId: string }, carol: { membershipId: string }, pendingP: { membershipId: string }, otherB: { membershipId: string };
let classId: string;
const TODAY = "2026-03-10";

const run = <T,>(w: W, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: W) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const pay = (m: string, cents: number, currency = "USD", receivedOn = TODAY, w: W = admin) =>
  run(w, (tx) => recordPayment(tx, act(w), { membershipId: m, currency, amountCents: cents, method: "CASH", receivedOn, today: TODAY }));

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "fee-a", { name: "Fee College" });
    B = await makeInstitution(db, "fee-b");
    admin = { institutionId: A.id, userId: (await makePerson(db, A.id, { role: "ADMIN", number: "AD" })).userId };
    adminB = { institutionId: B.id, userId: (await makePerson(db, B.id, { role: "ADMIN", number: "BAD" })).userId };
    alice = await makePerson(db, A.id, { number: "S1", name: "Alice" });
    bob = await makePerson(db, A.id, { number: "S2", name: "Bob" });
    carol = await makePerson(db, A.id, { number: "S3", name: "Carol" });
    pendingP = await makePerson(db, A.id, { number: "P1", name: "Pat", status: "PENDING" });
    otherB = await makePerson(db, B.id, { number: "B1", name: "Bea" });
  });
  const a = act(admin);
  const y = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  classId = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: y.id }))).id;
  for (const s of [alice, bob, carol]) await run(admin, (tx) => enrol(tx, a, { classId, membershipId: s.membershipId }));
  const enrolmentOfCarol = await run(admin, (tx) => tx.query.enrolments.findFirst({ where: (e, { eq: e2 }) => e2(e.membershipId, carol.membershipId) }));
  await run(admin, (tx) => withdraw(tx, a, enrolmentOfCarol!.id));
});
afterAll(async () => { await t.client.close(); });

describe("billing", () => {
  it("charges every active student once and skips withdrawn students", async () => {
    const r = await run(admin, (tx) => billClass(tx, act(admin), { classId, title: "Term 1 tuition", currency: "USD", amountCents: 15000 }));
    expect(r).toEqual({ created: 2, skipped: 0 });
    expect((await run(admin, (tx) => statement(tx, A.id, alice.membershipId))).balances).toEqual([{ currency: "USD", charged: 15000, paid: 0, balance: 15000 }]);
    expect((await run(admin, (tx) => statement(tx, A.id, carol.membershipId))).charges).toHaveLength(0);
  });

  it("refuses to bill the same item to the same class twice", async () => {
    await expect(run(admin, (tx) => billClass(tx, act(admin), { classId, title: "Term 1 tuition", currency: "USD", amountCents: 15000 }))).rejects.toMatchObject({ code: "ALREADY_BILLED" });
  });

  it("bills only newly enrolled students when billed again", async () => {
    const a = act(admin);
    const dave = await t.asOwner((db) => makePerson(db, A.id, { number: "S4", name: "Dave" }));
    await run(admin, (tx) => enrol(tx, a, { classId, membershipId: dave.membershipId }));
    const r = await run(admin, (tx) => billClass(tx, a, { classId, title: "Term 1 tuition", currency: "USD", amountCents: 15000 }));
    expect(r).toEqual({ created: 1, skipped: 2 });
  });

  it("charges one person, but only an approved member of this institution", async () => {
    await run(admin, (tx) => chargeMember(tx, act(admin), { membershipId: bob.membershipId, title: "Uniform", currency: "ZWG", amountCents: 50000, dueDate: "2026-04-01" }));
    await expect(run(admin, (tx) => chargeMember(tx, act(admin), { membershipId: pendingP.membershipId, title: "X", currency: "USD", amountCents: 100 }))).rejects.toMatchObject({ code: "NOT_APPROVED" });
    await expect(run(admin, (tx) => chargeMember(tx, act(admin), { membershipId: otherB.membershipId, title: "X", currency: "USD", amountCents: 100 }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses an empty class and an unknown class", async () => {
    const y = (await run(admin, (tx) => tx.query.academicYears.findFirst()))!;
    const empty = (await run(admin, (tx) => createClass(tx, act(admin), { name: "Empty", academicYearId: y.id }))).id;
    await expect(run(admin, (tx) => billClass(tx, act(admin), { classId: empty, title: "Fees", currency: "USD", amountCents: 100 }))).rejects.toMatchObject({ code: "NO_STUDENTS" });
    await expect(run(admin, (tx) => billClass(tx, act(admin), { classId: "6f1b0f62-5d1a-4d5e-9d63-884b658caf77", title: "Fees", currency: "USD", amountCents: 100 }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("payments and receipts", () => {
  it("numbers receipts 1, 2, 3 per institution, independently of other institutions", async () => {
    const r1 = await pay(alice.membershipId, 5000);
    const r2 = await pay(alice.membershipId, 2500);
    const rb = await run(adminB, (tx) => recordPayment(tx, act(adminB), { membershipId: otherB.membershipId, currency: "USD", amountCents: 100, method: "BANK", receivedOn: TODAY, today: TODAY }));
    expect([r1.receiptNumber, r2.receiptNumber, rb.receiptNumber]).toEqual([1, 2, 1]);
  });

  it("never reuses a receipt number, even after a payment is voided", async () => {
    const r = await pay(bob.membershipId, 1000);
    await run(admin, (tx) => voidPayment(tx, act(admin), r.id, "Entered in error"));
    const next = await pay(bob.membershipId, 1000);
    expect(next.receiptNumber).toBe(r.receiptNumber + 1);
  });

  it("allows only distinct receipt numbers under concurrent saves", async () => {
    const rs = await Promise.all([pay(carol.membershipId, 100), pay(carol.membershipId, 100), pay(carol.membershipId, 100)]);
    expect(new Set(rs.map((r) => r.receiptNumber)).size).toBe(3);
  });

  it("refuses future dates, unapproved people and people from another institution", async () => {
    await expect(pay(alice.membershipId, 100, "USD", "2026-03-11")).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await expect(pay(pendingP.membershipId, 100)).rejects.toMatchObject({ code: "NOT_APPROVED" });
    await expect(pay(otherB.membershipId, 100)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("computes the balance per currency and shows overpayment as credit", async () => {
    const s = await run(admin, (tx) => statement(tx, A.id, alice.membershipId));
    expect(s.balances).toEqual([{ currency: "USD", charged: 15000, paid: 7500, balance: 7500 }]);
    await pay(alice.membershipId, 10000);
    const s2 = await run(admin, (tx) => statement(tx, A.id, alice.membershipId));
    expect(s2.balances[0]!.balance).toBe(-2500);
    expect(s2.payments.map((p) => p.receiptNumber)).toContain(1);
  });

  it("builds a receipt with the institution name and the current balance", async () => {
    const [p] = (await run(admin, (tx) => statement(tx, A.id, alice.membershipId))).payments;
    const r = await run(admin, (tx) => getReceipt(tx, A.id, p!.id));
    expect(r).toMatchObject({ institutionName: "Fee College", member: { name: "Alice", memberNumber: "S1" }, currency: "USD", balance: -2500 });
    await expect(run(adminB, (tx) => getReceipt(tx, B.id, p!.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("voiding", () => {
  it("excludes voided charges from the balance, keeps them visible, and lets the item be re-billed", async () => {
    const before = await run(admin, (tx) => statement(tx, A.id, bob.membershipId));
    const tuition = before.charges.find((c) => c.title === "Term 1 tuition")!;
    await run(admin, (tx) => voidCharge(tx, act(admin), tuition.id, "Wrong amount"));
    const after = await run(admin, (tx) => statement(tx, A.id, bob.membershipId));
    expect(after.charges.find((c) => c.id === tuition.id)).toMatchObject({ voided: true, voidReason: "Wrong amount" });
    expect(after.balances.find((b) => b.currency === "USD")?.charged ?? 0).toBe(0);
    const r = await run(admin, (tx) => billClass(tx, act(admin), { classId, title: "Term 1 tuition", currency: "USD", amountCents: 12000 }));
    expect(r).toEqual({ created: 1, skipped: 2 });
  });

  it("cannot void twice, or void another institution's record", async () => {
    const s = await run(admin, (tx) => statement(tx, A.id, bob.membershipId));
    const voided = s.charges.find((c) => c.voided)!;
    await expect(run(admin, (tx) => voidCharge(tx, act(admin), voided.id, "Again"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const live = s.charges.find((c) => !c.voided)!;
    await expect(run(adminB, (tx) => voidCharge(tx, act(adminB), live.id, "Hijack"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("audits money events", async () => {
    const actions = (await run(admin, (tx) => tx.select({ a: auditLogs.action }).from(auditLogs))).map((r) => r.a);
    for (const a of ["fees.class_billed", "fees.charged", "fees.payment_recorded", "fees.charge_voided", "fees.payment_voided"]) expect(actions).toContain(a);
  });
});

describe("outstanding", () => {
  it("lists only people who owe, per currency, largest first", async () => {
    const rows = await run(admin, (tx) => outstanding(tx, A.id));
    expect(rows.every((r) => r.balance > 0)).toBe(true);
    expect(rows.find((r) => r.name === "Alice")).toBeUndefined(); // in credit
    expect(rows.find((r) => r.name === "Bob" && r.currency === "ZWG")?.balance).toBe(50000);
  });
});

describe("database guarantees", () => {
  it("cannot edit amounts or details of a charge, even directly", async () => {
    const [c] = await run(admin, (tx) => tx.select().from(feeCharges).where(eq(feeCharges.title, "Uniform")));
    await expectDbError(run(admin, (tx) => tx.update(feeCharges).set({ amountCents: 1 }).where(eq(feeCharges.id, c!.id))), /fee_row_immutable/);
    await expectDbError(run(admin, (tx) => tx.update(feePayments).set({ amountCents: 1 })), /fee_row_immutable/);
  });
  it("cannot change a voided record again", async () => {
    const [c] = await run(admin, (tx) => tx.select().from(feeCharges).where(eq(feeCharges.title, "Term 1 tuition")));
    const voided = (await run(admin, (tx) => tx.select().from(feeCharges))).find((x) => x.voidedAt)!;
    await expectDbError(run(admin, (tx) => tx.update(feeCharges).set({ voidReason: "Rewrite" }).where(eq(feeCharges.id, voided.id))), /fee_row_immutable/);
    expect(c).toBeTruthy();
  });
  it("the application role cannot delete money records", async () => {
    await expectDbError(run(admin, (tx) => tx.delete(feePayments)), /permission denied/i);
    await expectDbError(run(admin, (tx) => tx.delete(feeCharges)), /permission denied/i);
  });
  it("rejects a bad currency, method and amount at the database", async () => {
    await expectDbError(t.asOwner((db) => db.insert(feeCharges).values({ institutionId: A.id, membershipId: alice.membershipId, title: "x", currency: "EUR", amountCents: 100 })), /fee_charges_currency/);
    await expectDbError(t.asOwner((db) => db.insert(feeCharges).values({ institutionId: A.id, membershipId: alice.membershipId, title: "x", currency: "USD", amountCents: 0 })), /fee_charges_amount_range/);
    await expectDbError(t.asOwner((db) => db.insert(feePayments).values({ institutionId: A.id, membershipId: alice.membershipId, receiptNumber: 999, currency: "USD", amountCents: 100, method: "CHEQUE", receivedOn: TODAY })), /fee_payments_method/);
  });
  it("hides other institutions' money records", async () => {
    const mine = await run(admin, (tx) => tx.select().from(feePayments));
    expect(mine.every((p) => p.institutionId === A.id)).toBe(true);
    expect(await run(adminB, (tx) => tx.select().from(feeCharges))).toHaveLength(0);
  });
  it("memberships stay referenced (cannot attach a charge to someone in another institution)", async () => {
    await expectDbError(t.asOwner((db) => db.insert(feeCharges).values({ institutionId: A.id, membershipId: otherB.membershipId, title: "x", currency: "USD", amountCents: 100 })), /fee_charges_membership_fk/);
    expect(memberships).toBeTruthy();
  });
});
