import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { feeCharges, feePayments, feeReminders, guardianLinks, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { recordAudit } from "@/platform/audit";
import { overdueAmount } from "@/modules/reports/service";

export const REMINDER_COOLDOWN_DAYS = 7;
export const MAX_REMINDER_PEOPLE = 500;
export const MAX_RECIPIENTS_PER_PERSON = 6;

export interface ReminderLine {
  currency: string;
  balance: number;
  overdue: number;
}
export interface ReminderPerson {
  membershipId: string;
  name: string;
  email: string;
  lines: ReminderLine[];
  /** The person themselves (when they have a real address) and their parents or guardians, each once. */
  recipients: { email: string; name: string; isParent: boolean }[];
}
export interface ReminderPlan {
  people: ReminderPerson[];
  /** Owe money but were reminded within the cool-down. */
  recentlyReminded: number;
  /** Owe money but there is nobody with an address to tell. */
  unreachable: number;
  truncated: boolean;
}

/** Deleted accounts keep a placeholder address that must never be mailed. */
export const mailable = (email: string) => !email.toLowerCase().endsWith("@invalid.example");

/**
 * Who would be reminded right now. Voided money is ignored; currencies are never added together; people reminded in the last
 * week are skipped; erased or unapproved people are skipped. Pure read: it sends and records nothing.
 */
export async function planReminders(tx: Tx, institutionId: string, today: string, now: Date, opts: { overdueOnly: boolean }): Promise<ReminderPlan> {
  const live = (t: typeof feeCharges | typeof feePayments) => and(eq(t.institutionId, institutionId), isNull(t.voidedAt));
  const [charged, pastDue, paid] = await Promise.all([
    tx.select({ id: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})::bigint` }).from(feeCharges).where(live(feeCharges)).groupBy(feeCharges.membershipId, feeCharges.currency),
    tx.select({ id: feeCharges.membershipId, currency: feeCharges.currency, total: sql<number>`sum(${feeCharges.amountCents})::bigint` }).from(feeCharges).where(and(live(feeCharges), lt(feeCharges.dueDate, today))).groupBy(feeCharges.membershipId, feeCharges.currency),
    tx.select({ id: feePayments.membershipId, currency: feePayments.currency, total: sql<number>`sum(${feePayments.amountCents})::bigint` }).from(feePayments).where(live(feePayments)).groupBy(feePayments.membershipId, feePayments.currency),
  ]);
  const key = (id: string, c: string) => `${id}|${c}`;
  const paidBy = new Map(paid.map((p) => [key(p.id, p.currency), Number(p.total)]));
  const pastBy = new Map(pastDue.map((p) => [key(p.id, p.currency), Number(p.total)]));

  const byPerson = new Map<string, ReminderLine[]>();
  for (const c of charged) {
    const balance = Number(c.total) - (paidBy.get(key(c.id, c.currency)) ?? 0);
    if (balance <= 0) continue;
    const overdue = overdueAmount(balance, pastBy.get(key(c.id, c.currency)) ?? 0);
    if (opts.overdueOnly && overdue <= 0) continue;
    (byPerson.get(c.id) ?? byPerson.set(c.id, []).get(c.id)!).push({ currency: c.currency, balance, overdue });
  }
  if (byPerson.size === 0) return { people: [], recentlyReminded: 0, unreachable: 0, truncated: false };

  const since = new Date(now.getTime() - REMINDER_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
  const recent = new Set(
    (await tx.select({ id: feeReminders.membershipId }).from(feeReminders).where(and(eq(feeReminders.institutionId, institutionId), gt(feeReminders.sentAt, since)))).map((r) => r.id),
  );
  const people = await tx
    .select({ id: memberships.id, name: users.fullName, email: users.email })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.status, "APPROVED")));
  const info = new Map(people.map((p) => [p.id, p]));
  const parents = await tx
    .select({ student: guardianLinks.studentMembershipId, name: users.fullName, email: users.email })
    .from(guardianLinks)
    .innerJoin(memberships, and(eq(memberships.institutionId, guardianLinks.institutionId), eq(memberships.id, guardianLinks.guardianMembershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(guardianLinks.institutionId, institutionId), isNull(guardianLinks.revokedAt), eq(memberships.status, "APPROVED")));
  const parentsOf = new Map<string, { email: string; name: string }[]>();
  for (const p of parents) (parentsOf.get(p.student) ?? parentsOf.set(p.student, []).get(p.student)!).push(p);

  const out: ReminderPerson[] = [];
  let recentlyReminded = 0;
  let unreachable = 0;
  for (const [id, lines] of byPerson) {
    const me = info.get(id);
    if (!me) continue; // not approved, or erased
    if (recent.has(id)) {
      recentlyReminded += 1;
      continue;
    }
    const seen = new Set<string>();
    const recipients: ReminderPerson["recipients"] = [];
    const add = (email: string, name: string, isParent: boolean) => {
      const e = email.toLowerCase();
      if (!mailable(e) || seen.has(e) || recipients.length >= MAX_RECIPIENTS_PER_PERSON) return;
      seen.add(e);
      recipients.push({ email: e, name, isParent });
    };
    add(me.email, me.name, false);
    for (const g of parentsOf.get(id) ?? []) add(g.email, g.name, true);
    if (recipients.length === 0) {
      unreachable += 1;
      continue;
    }
    out.push({ membershipId: id, name: me.name, email: me.email, lines: lines.sort((a, b) => a.currency.localeCompare(b.currency)), recipients });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return { people: out.slice(0, MAX_REMINDER_PEOPLE), recentlyReminded, unreachable, truncated: out.length > MAX_REMINDER_PEOPLE };
}

/**
 * Plans AND records in one transaction, under a lock, so two people pressing the button at once (or a double click) cannot
 * both remind the same person. The caller sends the e-mails only after this commits.
 */
export async function claimReminders(tx: Tx, a: { institutionId: string; actorUserId: string }, today: string, now: Date, opts: { overdueOnly: boolean }): Promise<ReminderPlan> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"fee-reminders:" + a.institutionId}))`);
  const plan = await planReminders(tx, a.institutionId, today, now, opts);
  if (plan.people.length === 0) return plan;
  await tx.insert(feeReminders).values(
    plan.people.map((p) => ({
      institutionId: a.institutionId,
      membershipId: p.membershipId,
      sentBy: a.actorUserId,
      sentAt: now,
      recipients: p.recipients.length,
      owed: Object.fromEntries(p.lines.map((l) => [l.currency, l.balance])),
    })),
  );
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "fees.reminders_sent",
    entityType: "institution",
    entityId: a.institutionId,
    metadata: { people: plan.people.length, overdueOnly: opts.overdueOnly, skippedRecent: plan.recentlyReminded, unreachable: plan.unreachable },
  });
  return plan;
}
