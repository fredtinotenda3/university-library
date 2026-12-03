import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { classes, enrolments, feeCharges, feePayments, institutions, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { formatMoney } from "@/lib/money";

interface Actor {
  institutionId: string;
  actorUserId: string;
}

const lock = (tx: Tx, institutionId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"fees:" + institutionId}))`);

async function assertApprovedMember(tx: Tx, institutionId: string, membershipId: string) {
  const [m] = await tx
    .select({ id: memberships.id, name: users.fullName, memberNumber: memberships.memberNumber, status: memberships.status })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", "Person not found.");
  if (m.status !== "APPROVED") throw new DomainError("NOT_APPROVED", "Fees can only be charged to approved members.");
  return m;
}

/** Charges every actively enrolled student of a class. Students already billed for this item are skipped. */
export async function billClass(
  tx: Tx,
  a: Actor,
  v: { classId: string; title: string; currency: string; amountCents: number; dueDate?: string },
) {
  const [cls] = await tx
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, v.classId)))
    .limit(1);
  if (!cls) throw new DomainError("NOT_FOUND", "Class not found.");

  await lock(tx, a.institutionId);
  const students = await tx
    .select({ membershipId: enrolments.membershipId })
    .from(enrolments)
    .where(and(eq(enrolments.institutionId, a.institutionId), eq(enrolments.classId, cls.id), eq(enrolments.status, "ACTIVE")));
  if (students.length === 0) throw new DomainError("NO_STUDENTS", "Nobody is enrolled in this class yet.");

  const already = await tx
    .select({ membershipId: feeCharges.membershipId })
    .from(feeCharges)
    .where(and(eq(feeCharges.institutionId, a.institutionId), eq(feeCharges.classId, cls.id), eq(feeCharges.title, v.title), isNull(feeCharges.voidedAt)));
  const billed = new Set(already.map((r) => r.membershipId));
  const todo = students.filter((s) => !billed.has(s.membershipId));
  if (todo.length === 0) throw new DomainError("ALREADY_BILLED", `Everyone in ${cls.name} has already been charged "${v.title}".`);

  await tx.insert(feeCharges).values(
    todo.map((s) => ({
      institutionId: a.institutionId,
      membershipId: s.membershipId,
      classId: cls.id,
      title: v.title,
      currency: v.currency,
      amountCents: v.amountCents,
      dueDate: v.dueDate ?? null,
      createdBy: a.actorUserId,
    })),
  );
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "fees.class_billed",
    entityType: "class",
    entityId: cls.id,
    metadata: { class: cls.name, title: v.title, each: formatMoney(v.amountCents, v.currency), students: todo.length, skipped: students.length - todo.length },
  });
  return { created: todo.length, skipped: students.length - todo.length };
}

export async function chargeMember(
  tx: Tx,
  a: Actor,
  v: { membershipId: string; title: string; currency: string; amountCents: number; dueDate?: string },
) {
  const m = await assertApprovedMember(tx, a.institutionId, v.membershipId);
  const [row] = await tx
    .insert(feeCharges)
    .values({ institutionId: a.institutionId, membershipId: m.id, title: v.title, currency: v.currency, amountCents: v.amountCents, dueDate: v.dueDate ?? null, createdBy: a.actorUserId })
    .returning({ id: feeCharges.id });
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "fees.charged",
    entityType: "membership",
    entityId: m.id,
    metadata: { person: m.name, title: v.title, amount: formatMoney(v.amountCents, v.currency) },
  });
  return row!;
}

/** Records money received and assigns the next receipt number for the institution. */
export async function recordPayment(
  tx: Tx,
  a: Actor,
  v: { membershipId: string; currency: string; amountCents: number; method: string; reference?: string; receivedOn: string; today: string },
) {
  if (v.receivedOn > v.today) throw new DomainError("FUTURE_DATE", "The payment date cannot be in the future.");
  const m = await assertApprovedMember(tx, a.institutionId, v.membershipId);

  await lock(tx, a.institutionId);
  const [{ next }] = await tx
    .select({ next: sql<number>`coalesce(max(${feePayments.receiptNumber}), 0) + 1` })
    .from(feePayments)
    .where(eq(feePayments.institutionId, a.institutionId));
  const [row] = await tx
    .insert(feePayments)
    .values({
      institutionId: a.institutionId,
      membershipId: m.id,
      receiptNumber: Number(next),
      currency: v.currency,
      amountCents: v.amountCents,
      method: v.method,
      reference: v.reference ?? null,
      receivedOn: v.receivedOn,
      createdBy: a.actorUserId,
    })
    .returning({ id: feePayments.id, receiptNumber: feePayments.receiptNumber });
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "fees.payment_recorded",
    entityType: "membership",
    entityId: m.id,
    metadata: { person: m.name, receipt: row!.receiptNumber, amount: formatMoney(v.amountCents, v.currency), method: v.method },
  });
  return row!;
}

async function voidRow(tx: Tx, a: Actor, kind: "charge" | "payment", id: string, reason: string) {
  const table = kind === "charge" ? feeCharges : feePayments;
  const [row] = await tx
    .update(table)
    .set({ voidedAt: new Date(), voidedBy: a.actorUserId, voidReason: reason })
    .where(and(eq(table.institutionId, a.institutionId), eq(table.id, id), isNull(table.voidedAt)))
    .returning({ membershipId: table.membershipId, amountCents: table.amountCents, currency: table.currency });
  if (!row) throw new DomainError("NOT_FOUND", `That ${kind} does not exist or was already voided.`);
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: kind === "charge" ? "fees.charge_voided" : "fees.payment_voided",
    entityType: "membership",
    entityId: row.membershipId,
    metadata: { amount: formatMoney(row.amountCents, row.currency), reason },
  });
}
export const voidCharge = (tx: Tx, a: Actor, id: string, reason: string) => voidRow(tx, a, "charge", id, reason);
export const voidPayment = (tx: Tx, a: Actor, id: string, reason: string) => voidRow(tx, a, "payment", id, reason);

export interface Balance {
  currency: string;
  charged: number;
  paid: number;
  /** Positive: owes. Negative: in credit. */
  balance: number;
}

/** Sums non-voided rows per currency. Pure, so it is easy to test. */
export function summarise(
  charges: { currency: string; amountCents: number; voided: boolean }[],
  payments: { currency: string; amountCents: number; voided: boolean }[],
): Balance[] {
  const by = new Map<string, Balance>();
  const get = (c: string) => by.get(c) ?? by.set(c, { currency: c, charged: 0, paid: 0, balance: 0 }).get(c)!;
  for (const c of charges) if (!c.voided) get(c.currency).charged += c.amountCents;
  for (const p of payments) if (!p.voided) get(p.currency).paid += p.amountCents;
  for (const b of by.values()) b.balance = b.charged - b.paid;
  return [...by.values()].sort((x, y) => x.currency.localeCompare(y.currency));
}

export async function statement(tx: Tx, institutionId: string, membershipId: string) {
  const [m] = await tx
    .select({ name: users.fullName, memberNumber: memberships.memberNumber })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", "Person not found.");

  const charges = (
    await tx
      .select({ id: feeCharges.id, title: feeCharges.title, currency: feeCharges.currency, amountCents: feeCharges.amountCents, dueDate: feeCharges.dueDate, createdAt: feeCharges.createdAt, voidedAt: feeCharges.voidedAt, voidReason: feeCharges.voidReason })
      .from(feeCharges)
      .where(and(eq(feeCharges.institutionId, institutionId), eq(feeCharges.membershipId, membershipId)))
      .orderBy(desc(feeCharges.createdAt))
  ).map((c) => ({ ...c, voided: c.voidedAt !== null }));
  const payments = (
    await tx
      .select({ id: feePayments.id, receiptNumber: feePayments.receiptNumber, currency: feePayments.currency, amountCents: feePayments.amountCents, method: feePayments.method, reference: feePayments.reference, receivedOn: feePayments.receivedOn, voidedAt: feePayments.voidedAt, voidReason: feePayments.voidReason })
      .from(feePayments)
      .where(and(eq(feePayments.institutionId, institutionId), eq(feePayments.membershipId, membershipId)))
      .orderBy(desc(feePayments.receivedOn), desc(feePayments.receiptNumber))
  ).map((p) => ({ ...p, voided: p.voidedAt !== null }));

  return { member: m, balances: summarise(charges, payments), charges, payments };
}
export type Statement = Awaited<ReturnType<typeof statement>>;

/** People who currently owe money, largest balance first within each currency. */
export async function outstanding(tx: Tx, institutionId: string) {
  const owed = await tx
    .select({ membershipId: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})` })
    .from(feeCharges)
    .where(and(eq(feeCharges.institutionId, institutionId), isNull(feeCharges.voidedAt)))
    .groupBy(feeCharges.membershipId, feeCharges.currency);
  const paid = await tx
    .select({ membershipId: feePayments.membershipId, currency: feePayments.currency, total: sql<number>`sum(${feePayments.amountCents})` })
    .from(feePayments)
    .where(and(eq(feePayments.institutionId, institutionId), isNull(feePayments.voidedAt)))
    .groupBy(feePayments.membershipId, feePayments.currency);

  const paidBy = new Map(paid.map((p) => [`${p.membershipId}|${p.currency}`, Number(p.total)]));
  const rows = owed
    .map((o) => ({ membershipId: o.membershipId, currency: o.currency, balance: Number(o.total) - (paidBy.get(`${o.membershipId}|${o.currency}`) ?? 0) }))
    .filter((r) => r.balance > 0);
  if (rows.length === 0) return [];

  const people = await tx
    .select({ membershipId: memberships.id, name: users.fullName, memberNumber: memberships.memberNumber })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.institutionId, institutionId))
    .orderBy(asc(users.fullName));
  const info = new Map(people.map((p) => [p.membershipId, p]));
  return rows
    .map((r) => ({ ...r, name: info.get(r.membershipId)?.name ?? "Unknown", memberNumber: info.get(r.membershipId)?.memberNumber ?? "" }))
    .sort((x, y) => x.currency.localeCompare(y.currency) || y.balance - x.balance)
    .slice(0, 500);
}

/** One receipt with the institution name and the person's current balance in that currency. */
export async function getReceipt(tx: Tx, institutionId: string, paymentId: string) {
  const [p] = await tx
    .select({
      id: feePayments.id,
      membershipId: feePayments.membershipId,
      receiptNumber: feePayments.receiptNumber,
      currency: feePayments.currency,
      amountCents: feePayments.amountCents,
      method: feePayments.method,
      reference: feePayments.reference,
      receivedOn: feePayments.receivedOn,
      voidedAt: feePayments.voidedAt,
      voidReason: feePayments.voidReason,
      institutionName: institutions.name,
    })
    .from(feePayments)
    .innerJoin(institutions, eq(institutions.id, feePayments.institutionId))
    .where(and(eq(feePayments.institutionId, institutionId), eq(feePayments.id, paymentId)))
    .limit(1);
  if (!p) throw new DomainError("NOT_FOUND", "Receipt not found.");
  const s = await statement(tx, institutionId, p.membershipId);
  return { ...p, member: s.member, balance: s.balances.find((b) => b.currency === p.currency)?.balance ?? 0 };
}
