import { and, desc, eq, gte, isNull, lte, lt, sql } from "drizzle-orm";
import { academicYears, attendanceRecords, books, borrowRecords, classes, enrolments, feeCharges, feePayments, memberships } from "@/database/schema";
import { gradeFor, type GradeBand } from "@/modules/academics/grade-calc";
import { getGradeScale } from "@/modules/academics/grade-scale";
import { classGradebook } from "@/modules/academics/grades";
import type { Marker } from "@/modules/academics/attendance";
import type { Tx } from "@/platform/db/types";
import { addDays } from "@/platform/time";

/* ------------------------------- pure maths ------------------------------ */

export interface AttendanceCounts {
  PRESENT: number;
  LATE: number;
  ABSENT: number;
  EXCUSED: number;
}

/** Share of counted sessions attended. Late counts as attended; excused sessions are left out. Null when nothing was counted. */
export function attendanceRate(c: AttendanceCounts): number | null {
  const counted = c.PRESENT + c.LATE + c.ABSENT;
  return counted === 0 ? null : Math.round(((c.PRESENT + c.LATE) / counted) * 1000) / 10;
}

/** Percent paid of what was charged (0..100, one decimal). Null when nothing was charged. Over-payment does not exceed 100. */
export function collectionRate(chargedCents: number, paidCents: number): number | null {
  if (chargedCents <= 0) return null;
  return Math.min(100, Math.round((paidCents / chargedCents) * 1000) / 10);
}

/** What is overdue for one person: the part of their balance that belongs to charges already past their due date. */
export function overdueAmount(balanceCents: number, pastDueChargedCents: number): number {
  return Math.max(0, Math.min(balanceCents, pastDueChargedCents));
}

/** The six month starts (YYYY-MM-01) ending with the month of `today`, oldest first. */
export function lastMonths(today: string, n = 6): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: n }, (_, i) => {
    const idx = y * 12 + (m - 1) - (n - 1 - i);
    return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
  });
}

/* --------------------------------- people -------------------------------- */

export async function peopleOverview(tx: Tx, institutionId: string) {
  const roles = await tx
    .select({ role: memberships.role, status: memberships.status, n: sql<number>`count(*)::int` })
    .from(memberships)
    .where(eq(memberships.institutionId, institutionId))
    .groupBy(memberships.role, memberships.status);
  const byRole: Record<string, number> = {};
  let pending = 0;
  for (const r of roles) {
    if (r.status === "APPROVED") byRole[r.role] = (byRole[r.role] ?? 0) + r.n;
    if (r.status === "PENDING") pending += r.n;
  }

  const perClass = await tx
    .select({ classId: classes.id, name: classes.name, capacity: classes.capacity, n: sql<number>`count(${enrolments.id})::int` })
    .from(classes)
    .leftJoin(enrolments, and(eq(enrolments.institutionId, classes.institutionId), eq(enrolments.classId, classes.id), eq(enrolments.status, "ACTIVE")))
    .where(eq(classes.institutionId, institutionId))
    .groupBy(classes.id, classes.name, classes.capacity)
    .orderBy(desc(sql`count(${enrolments.id})`), classes.name)
    .limit(50);

  // Approved plain members with no active enrolment anywhere: students (or parents) not placed in a class.
  const [{ unplaced }] = await tx
    .select({ unplaced: sql<number>`count(*)::int` })
    .from(memberships)
    .where(
      and(
        eq(memberships.institutionId, institutionId),
        eq(memberships.status, "APPROVED"),
        eq(memberships.role, "MEMBER"),
        sql`not exists (select 1 from ${enrolments} e where e.institution_id = ${memberships.institutionId} and e.membership_id = ${memberships.id} and e.status = 'ACTIVE')`,
      ),
    );
  return { byRole, pending, perClass, unplaced };
}

/* ------------------------------- attendance ------------------------------ */

export async function attendanceOverview(tx: Tx, institutionId: string, today: string, days = 30) {
  const from = addDays(today, -(days - 1));
  const rows = await tx
    .select({ classId: attendanceRecords.classId, name: classes.name, status: attendanceRecords.status, n: sql<number>`count(*)::int` })
    .from(attendanceRecords)
    .innerJoin(classes, and(eq(classes.institutionId, attendanceRecords.institutionId), eq(classes.id, attendanceRecords.classId)))
    .where(and(eq(attendanceRecords.institutionId, institutionId), gte(attendanceRecords.date, from), lte(attendanceRecords.date, today)))
    .groupBy(attendanceRecords.classId, classes.name, attendanceRecords.status);

  const empty = (): AttendanceCounts => ({ PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 });
  const total = empty();
  const per = new Map<string, { name: string; counts: AttendanceCounts }>();
  for (const r of rows) {
    total[r.status] += r.n;
    const e = per.get(r.classId) ?? per.set(r.classId, { name: r.name, counts: empty() }).get(r.classId)!;
    e.counts[r.status] += r.n;
  }
  const byClass = [...per.values()]
    .map((e) => ({ name: e.name, counts: e.counts, rate: attendanceRate(e.counts) }))
    .sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || a.name.localeCompare(b.name));
  return { from, to: today, days, total, rate: attendanceRate(total), byClass };
}

/* --------------------------------- finance ------------------------------- */

export interface CurrencyFinance {
  currency: string;
  charged: number;
  paid: number;
  outstanding: number;
  overdue: number;
  debtors: number;
  collectionRate: number | null;
  /** Payments received per month, oldest first. */
  monthly: { month: string; cents: number }[];
}

/** Money overview per currency (never mixed). Voided rows are ignored everywhere. */
export async function financeOverview(tx: Tx, institutionId: string, today: string): Promise<CurrencyFinance[]> {
  const live = (t: typeof feeCharges | typeof feePayments) => and(eq(t.institutionId, institutionId), isNull(t.voidedAt));
  const [charged, pastDue, paid] = await Promise.all([
    tx.select({ id: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})::bigint` }).from(feeCharges).where(live(feeCharges)).groupBy(feeCharges.membershipId, feeCharges.currency),
    tx.select({ id: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})::bigint` }).from(feeCharges).where(and(live(feeCharges), lt(feeCharges.dueDate, today))).groupBy(feeCharges.membershipId, feeCharges.currency),
    tx.select({ id: feePayments.membershipId, currency: feePayments.currency, total: sql<number>`sum(${feePayments.amountCents})::bigint` }).from(feePayments).where(live(feePayments)).groupBy(feePayments.membershipId, feePayments.currency),
  ]);

  const key = (id: string, c: string) => `${id}|${c}`;
  const paidBy = new Map(paid.map((p) => [key(p.id, p.currency), Number(p.total)]));
  const pastBy = new Map(pastDue.map((p) => [key(p.id, p.currency), Number(p.total)]));
  const out = new Map<string, CurrencyFinance>();
  const get = (c: string) => out.get(c) ?? out.set(c, { currency: c, charged: 0, paid: 0, outstanding: 0, overdue: 0, debtors: 0, collectionRate: null, monthly: [] }).get(c)!;

  for (const c of charged) {
    const f = get(c.currency);
    const total = Number(c.total);
    const p = paidBy.get(key(c.id, c.currency)) ?? 0;
    f.charged += total;
    const balance = total - p;
    if (balance > 0) {
      f.outstanding += balance;
      f.debtors += 1;
      f.overdue += overdueAmount(balance, pastBy.get(key(c.id, c.currency)) ?? 0);
    }
  }
  for (const p of paid) get(p.currency).paid += Number(p.total);

  const months = lastMonths(today, 6);
  const monthly = await tx
    .select({ currency: feePayments.currency, month: sql<string>`to_char(date_trunc('month', ${feePayments.receivedOn}::timestamp), 'YYYY-MM-DD')`, total: sql<number>`sum(${feePayments.amountCents})::bigint` })
    .from(feePayments)
    .where(and(live(feePayments), gte(feePayments.receivedOn, months[0]!), lte(feePayments.receivedOn, today)))
    .groupBy(feePayments.currency, sql`date_trunc('month', ${feePayments.receivedOn}::timestamp)`);
  for (const f of out.values()) {
    f.monthly = months.map((m) => ({ month: m, cents: Number(monthly.find((x) => x.currency === f.currency && x.month === m)?.total ?? 0) }));
    f.collectionRate = collectionRate(f.charged, f.paid);
  }
  return [...out.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/* ---------------------------- attendance trend ---------------------------- */

/** Attendance rate for each day that has records in the period, oldest first. Days with nothing counted are left out, not drawn as zero. */
export async function attendanceDaily(tx: Tx, institutionId: string, today: string, days = 30) {
  const from = addDays(today, -(days - 1));
  const rows = await tx
    .select({ date: attendanceRecords.date, status: attendanceRecords.status, n: sql<number>`count(*)::int` })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.institutionId, institutionId), gte(attendanceRecords.date, from), lte(attendanceRecords.date, today)))
    .groupBy(attendanceRecords.date, attendanceRecords.status);
  const per = new Map<string, AttendanceCounts>();
  for (const r of rows) {
    const c = per.get(r.date) ?? per.set(r.date, { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 }).get(r.date)!;
    c[r.status] += r.n;
  }
  return [...per.entries()]
    .map(([date, c]) => ({ date, rate: attendanceRate(c) }))
    .filter((d): d is { date: string; rate: number } => d.rate !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* --------------------------------- library -------------------------------- */

export async function libraryOverview(tx: Tx, institutionId: string, today: string) {
  const months = lastMonths(today, 6);
  const since = `${months[0]}`;
  const loans = await tx
    .select({ month: sql<string>`to_char(date_trunc('month', ${borrowRecords.borrowDate}), 'YYYY-MM-01')`, n: sql<number>`count(*)::int` })
    .from(borrowRecords)
    .where(and(eq(borrowRecords.institutionId, institutionId), gte(borrowRecords.borrowDate, sql`${since}::date`)))
    .groupBy(sql`1`);
  const byMonth = new Map(loans.map((l) => [l.month, l.n]));
  const [active] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(borrowRecords)
    .where(and(eq(borrowRecords.institutionId, institutionId), eq(borrowRecords.status, "BORROWED")));
  const [overdue] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(borrowRecords)
    .where(and(eq(borrowRecords.institutionId, institutionId), eq(borrowRecords.status, "BORROWED"), lt(borrowRecords.dueDate, today)));
  const top = await tx
    .select({ title: books.title, n: sql<number>`count(*)::int` })
    .from(borrowRecords)
    .innerJoin(books, and(eq(books.institutionId, borrowRecords.institutionId), eq(books.id, borrowRecords.bookId)))
    .where(and(eq(borrowRecords.institutionId, institutionId), gte(borrowRecords.borrowDate, sql`${since}::date`)))
    .groupBy(books.id, books.title)
    .orderBy(desc(sql`count(*)`), books.title)
    .limit(5);
  return { monthly: months.map((m) => ({ month: m, n: byMonth.get(m) ?? 0 })), active: active!.n, overdue: overdue!.n, top };
}

/* ------------------------------- performance ------------------------------ */

export const gradeDistribution = (percents: (number | null)[], scale: readonly GradeBand[]) => {
  const out = new Map<string, number>();
  for (const b of [...scale].sort((a, b) => b.min - a.min)) out.set(b.grade, 0);
  for (const p of percents) {
    const g = gradeFor(p, scale);
    if (g) out.set(g, (out.get(g) ?? 0) + 1);
  }
  return [...out.entries()].map(([grade, n]) => ({ grade, n }));
};

/** Averages and grade spread for the classes of the current academic year (at most 40). Only students who have at least one mark count. */
export async function performanceOverview(tx: Tx, who: Marker) {
  const [year] = await tx
    .select({ id: academicYears.id, name: academicYears.name })
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, who.institutionId), eq(academicYears.isCurrent, true)))
    .limit(1);
  if (!year) return null;
  const list = await tx
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(and(eq(classes.institutionId, who.institutionId), eq(classes.academicYearId, year.id)))
    .orderBy(classes.name)
    .limit(40);
  const { scale } = await getGradeScale(tx, who.institutionId);
  const all: (number | null)[] = [];
  const perClass: { name: string; average: number | null; students: number }[] = [];
  for (const c of list) {
    const book = await classGradebook(tx, who, c.id);
    const percents = book.rows.map((r) => r.percent).filter((p): p is number => p !== null);
    all.push(...percents);
    perClass.push({
      name: c.name,
      students: percents.length,
      average: percents.length ? Math.round((percents.reduce((s, p) => s + p, 0) / percents.length) * 10) / 10 : null,
    });
  }
  return { yearName: year.name, perClass, distribution: gradeDistribution(all, scale), students: all.length };
}
