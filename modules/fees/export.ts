import { and, asc, eq, gte, isNull, lte, sql, type SQL } from "drizzle-orm";
import { feeCharges, feePayments, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";

export const EXPORT_KINDS = ["balances", "payments", "charges"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const MAX_EXPORT_ROWS = 20_000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const decimal = (cents: number) => `${cents < 0 ? "-" : ""}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;

export interface FeeExport {
  filename: string;
  rows: (string | number)[][];
}

function range(from: string | undefined, to: string | undefined) {
  if (from && !ISO_DATE.test(from)) throw new DomainError("INVALID_DATE", "The start date is not a valid date.");
  if (to && !ISO_DATE.test(to)) throw new DomainError("INVALID_DATE", "The end date is not a valid date.");
  if (from && to && from > to) throw new DomainError("INVALID_DATE", "The start date is after the end date.");
  return { from, to };
}

/**
 * Builds one fee export. Rows are plain data; `toCsv` makes them spreadsheet-safe. Voided rows are listed and marked, never hidden,
 * and never counted in balances. Amounts are decimal text with the currency in its own column (currencies are never added together).
 */
export async function feeExport(
  tx: Tx,
  a: { institutionId: string; actorUserId: string },
  kind: ExportKind,
  opts: { from?: string; to?: string; today: string },
): Promise<FeeExport> {
  const { from, to } = range(opts.from, opts.to);
  const inst = a.institutionId;
  let header: string[];
  let rows: (string | number)[][];

  if (kind === "payments") {
    const where: SQL[] = [eq(feePayments.institutionId, inst)];
    if (from) where.push(gte(feePayments.receivedOn, from));
    if (to) where.push(lte(feePayments.receivedOn, to));
    const data = await tx
      .select({
        receipt: feePayments.receiptNumber,
        date: feePayments.receivedOn,
        name: users.fullName,
        number: memberships.memberNumber,
        currency: feePayments.currency,
        amount: feePayments.amountCents,
        method: feePayments.method,
        reference: feePayments.reference,
        voidedAt: feePayments.voidedAt,
        reason: feePayments.voidReason,
      })
      .from(feePayments)
      .innerJoin(memberships, and(eq(memberships.institutionId, feePayments.institutionId), eq(memberships.id, feePayments.membershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(...where))
      .orderBy(asc(feePayments.receivedOn), asc(feePayments.receiptNumber))
      .limit(MAX_EXPORT_ROWS + 1);
    header = ["Receipt", "Date received", "Name", "ID number", "Currency", "Amount", "Method", "Reference", "Status", "Void reason"];
    rows = data.map((r) => [r.receipt, r.date, r.name, r.number, r.currency, decimal(r.amount), r.method, r.reference ?? "", r.voidedAt ? "VOIDED" : "OK", r.reason ?? ""]);
  } else if (kind === "charges") {
    const where: SQL[] = [eq(feeCharges.institutionId, inst)];
    if (from) where.push(gte(sql`${feeCharges.createdAt}::date`, sql`${from}::date`));
    if (to) where.push(lte(sql`${feeCharges.createdAt}::date`, sql`${to}::date`));
    const data = await tx
      .select({
        created: sql<string>`to_char(${feeCharges.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
        name: users.fullName,
        number: memberships.memberNumber,
        title: feeCharges.title,
        currency: feeCharges.currency,
        amount: feeCharges.amountCents,
        due: feeCharges.dueDate,
        voidedAt: feeCharges.voidedAt,
        reason: feeCharges.voidReason,
      })
      .from(feeCharges)
      .innerJoin(memberships, and(eq(memberships.institutionId, feeCharges.institutionId), eq(memberships.id, feeCharges.membershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(...where))
      .orderBy(asc(feeCharges.createdAt), asc(feeCharges.id))
      .limit(MAX_EXPORT_ROWS + 1);
    header = ["Date charged", "Name", "ID number", "Item", "Currency", "Amount", "Due date", "Status", "Void reason"];
    rows = data.map((r) => [r.created, r.name, r.number, r.title, r.currency, decimal(r.amount), r.due ?? "", r.voidedAt ? "VOIDED" : "OK", r.reason ?? ""]);
  } else {
    // One row per person and currency: what was charged, what was paid, what is left. Voided rows are excluded.
    const charged = await tx
      .select({ id: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})` })
      .from(feeCharges)
      .where(and(eq(feeCharges.institutionId, inst), isNull(feeCharges.voidedAt)))
      .groupBy(feeCharges.membershipId, feeCharges.currency);
    const paid = await tx
      .select({ id: feePayments.membershipId, currency: feePayments.currency, total: sql<number>`sum(${feePayments.amountCents})` })
      .from(feePayments)
      .where(and(eq(feePayments.institutionId, inst), isNull(feePayments.voidedAt)))
      .groupBy(feePayments.membershipId, feePayments.currency);
    const people = await tx
      .select({ id: memberships.id, name: users.fullName, number: memberships.memberNumber })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.institutionId, inst));
    const info = new Map(people.map((p) => [p.id, p]));
    const keys = new Map<string, { id: string; currency: string; charged: number; paid: number }>();
    const slot = (id: string, currency: string) => keys.get(`${id}|${currency}`) ?? keys.set(`${id}|${currency}`, { id, currency, charged: 0, paid: 0 }).get(`${id}|${currency}`)!;
    for (const c of charged) slot(c.id, c.currency).charged = Number(c.total);
    for (const p of paid) slot(p.id, p.currency).paid = Number(p.total);
    header = ["Name", "ID number", "Currency", "Charged", "Paid", "Balance (positive = owes)"];
    rows = [...keys.values()]
      .map((k) => ({ ...k, name: info.get(k.id)?.name ?? "", number: info.get(k.id)?.number ?? "" }))
      .sort((x, y) => x.currency.localeCompare(y.currency) || x.name.localeCompare(y.name))
      .map((k) => [k.name, k.number, k.currency, decimal(k.charged), decimal(k.paid), decimal(k.charged - k.paid)]);
  }

  if (rows.length > MAX_EXPORT_ROWS) {
    throw new DomainError("EXPORT_TOO_LARGE", `That export has more than ${MAX_EXPORT_ROWS.toLocaleString("en")} rows. Choose a shorter date range.`);
  }
  await recordAudit(tx, {
    institutionId: inst,
    actorUserId: a.actorUserId,
    action: "fees.exported",
    entityType: "institution",
    entityId: inst,
    metadata: { kind, from: from ?? null, to: to ?? null, rows: rows.length },
  });
  return { filename: `fees-${kind}-${opts.today}.csv`, rows: [header, ...rows] };
}
