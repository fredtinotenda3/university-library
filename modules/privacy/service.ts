import { randomBytes } from "node:crypto";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import {
  accountTokens,
  assessments,
  attendanceRecords,
  books,
  borrowRecords,
  classes,
  enrolments,
  feeCharges,
  feePayments,
  guardianInvites,
  guardianLinks,
  institutions,
  marks,
  memberships,
  users,
} from "@/database/schema";
import type { Database, Tx } from "@/platform/db/types";
import { withTenant } from "@/platform/db/tenant";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { summarise } from "@/modules/fees/service";
import { formatMoney } from "@/lib/money";

const NIL_INSTITUTION = "00000000-0000-4000-8000-000000000000";
export const ERASED_PREFIX = "ERASED-";

type Target = { id: string; userId: string; role: string; status: string; memberNumber: string };

async function loadTarget(tx: Tx, institutionId: string, membershipId: string): Promise<Target> {
  const [m] = await tx
    .select({ id: memberships.id, userId: memberships.userId, role: memberships.role, status: memberships.status, memberNumber: memberships.memberNumber })
    .from(memberships)
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", "Person not found.");
  return m;
}

/* ------------------------------ export ----------------------------------- */

/**
 * Everything this institution holds about one person, as plain data (a "subject access" copy).
 * Marks are limited to published results. Other people are never named: links to parents and students show the relationship only.
 */
export async function exportMemberData(tx: Tx, a: { institutionId: string; actorUserId: string }, membershipId: string, now: Date = new Date()) {
  const m = await loadTarget(tx, a.institutionId, membershipId);
  const [[person], [inst]] = await Promise.all([
    tx
      .select({ fullName: users.fullName, email: users.email, memberNumber: memberships.memberNumber, role: memberships.role, status: memberships.status, joinedAt: memberships.createdAt, hasIdDocument: sql<boolean>`${memberships.idDocumentPath} is not null` })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, m.id)))
      .limit(1),
    tx.select({ name: institutions.name }).from(institutions).where(eq(institutions.id, a.institutionId)).limit(1),
  ]);

  const [loans, classRows, attendance, results, charges, payments, asGuardian, asStudent] = await Promise.all([
    tx
      .select({ title: books.title, borrowedAt: borrowRecords.borrowDate, dueDate: borrowRecords.dueDate, returnedOn: borrowRecords.returnDate, status: borrowRecords.status })
      .from(borrowRecords)
      .innerJoin(books, eq(books.id, borrowRecords.bookId))
      .where(eq(borrowRecords.userId, m.userId)),
    tx
      .select({ class: classes.name, status: enrolments.status, enrolledAt: enrolments.enrolledAt, withdrawnAt: enrolments.withdrawnAt })
      .from(enrolments)
      .innerJoin(classes, and(eq(classes.institutionId, enrolments.institutionId), eq(classes.id, enrolments.classId)))
      .where(and(eq(enrolments.institutionId, a.institutionId), eq(enrolments.membershipId, m.id))),
    tx
      .select({ class: classes.name, date: attendanceRecords.date, status: attendanceRecords.status, note: attendanceRecords.note })
      .from(attendanceRecords)
      .innerJoin(classes, and(eq(classes.institutionId, attendanceRecords.institutionId), eq(classes.id, attendanceRecords.classId)))
      .where(and(eq(attendanceRecords.institutionId, a.institutionId), eq(attendanceRecords.membershipId, m.id))),
    tx
      .select({ class: classes.name, assessment: assessments.title, kind: assessments.kind, heldOn: assessments.heldOn, score: marks.score, maxScore: assessments.maxScore })
      .from(marks)
      .innerJoin(assessments, and(eq(assessments.institutionId, marks.institutionId), eq(assessments.id, marks.assessmentId)))
      .innerJoin(classes, and(eq(classes.institutionId, assessments.institutionId), eq(classes.id, assessments.classId)))
      .where(and(eq(marks.institutionId, a.institutionId), eq(marks.membershipId, m.id), eq(assessments.isPublished, true))),
    tx
      .select({ title: feeCharges.title, currency: feeCharges.currency, amountCents: feeCharges.amountCents, dueDate: feeCharges.dueDate, createdAt: feeCharges.createdAt, voidedAt: feeCharges.voidedAt })
      .from(feeCharges)
      .where(and(eq(feeCharges.institutionId, a.institutionId), eq(feeCharges.membershipId, m.id))),
    tx
      .select({ receiptNumber: feePayments.receiptNumber, currency: feePayments.currency, amountCents: feePayments.amountCents, method: feePayments.method, receivedOn: feePayments.receivedOn, voidedAt: feePayments.voidedAt })
      .from(feePayments)
      .where(and(eq(feePayments.institutionId, a.institutionId), eq(feePayments.membershipId, m.id))),
    tx.select({ relationship: guardianLinks.relationship, since: guardianLinks.createdAt, removedAt: guardianLinks.revokedAt }).from(guardianLinks).where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.guardianMembershipId, m.id))),
    tx.select({ relationship: guardianLinks.relationship, since: guardianLinks.createdAt, removedAt: guardianLinks.revokedAt }).from(guardianLinks).where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.studentMembershipId, m.id))),
  ]);

  await recordAudit(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId, action: "privacy.exported", entityType: "membership", entityId: m.id, metadata: { self: a.actorUserId === m.userId } });
  return {
    generatedAt: now.toISOString(),
    institution: inst?.name ?? "",
    person,
    libraryLoans: loans,
    classEnrolments: classRows,
    attendance,
    publishedResults: results,
    feeCharges: charges.map((c) => ({ ...c, amount: formatMoney(c.amountCents, c.currency) })),
    feePayments: payments.map((p) => ({ ...p, amount: formatMoney(p.amountCents, p.currency) })),
    linksAsParentOrGuardian: asGuardian,
    linksAsStudent: asStudent,
    note: "Only published results are included. People linked to this record are not named here.",
  };
}

/* ------------------------------ erasure ---------------------------------- */

/** Reasons a person's record cannot be erased yet. Empty means it can. */
export async function erasureBlockers(tx: Tx, institutionId: string, m: Target): Promise<string[]> {
  const out: string[] = [];
  if (m.role === "ADMIN" && m.status === "APPROVED") {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(memberships).where(and(eq(memberships.institutionId, institutionId), eq(memberships.role, "ADMIN"), eq(memberships.status, "APPROVED")));
    if (n <= 1) out.push("they are the only administrator");
  }
  const [{ loans }] = await tx.select({ loans: sql<number>`count(*)::int` }).from(borrowRecords).where(and(eq(borrowRecords.userId, m.userId), eq(borrowRecords.status, "BORROWED")));
  if (loans > 0) out.push(`${loans} library book(s) have not been returned`);
  const [{ teaching }] = await tx.select({ teaching: sql<number>`count(*)::int` }).from(classes).where(and(eq(classes.institutionId, institutionId), eq(classes.teacherMembershipId, m.id)));
  if (teaching > 0) out.push(`they are the teacher of ${teaching} class(es); reassign them first`);
  const [charges, payments] = await Promise.all([
    tx.select({ currency: feeCharges.currency, amountCents: feeCharges.amountCents, voided: sql<boolean>`${feeCharges.voidedAt} is not null` }).from(feeCharges).where(and(eq(feeCharges.institutionId, institutionId), eq(feeCharges.membershipId, m.id))),
    tx.select({ currency: feePayments.currency, amountCents: feePayments.amountCents, voided: sql<boolean>`${feePayments.voidedAt} is not null` }).from(feePayments).where(and(eq(feePayments.institutionId, institutionId), eq(feePayments.membershipId, m.id))),
  ]);
  for (const b of summarise(charges, payments)) if (b.balance > 0) out.push(`they owe ${formatMoney(b.balance, b.currency)}`);
  return out;
}

/**
 * Removes what the institution holds to IDENTIFY the person and ends their access: ID number and ID document reference are replaced or
 * dropped, guardian links and invitations are removed, active enrolments are withdrawn. Marks, attendance and fee records stay as the
 * institution's own record (they are needed for results and accounts) but no longer carry a usable ID number. The person's name and
 * e-mail live on their account, which they remove themselves with "Delete my account" (see docs/runbooks/data-protection.md).
 */
async function eraseCore(tx: Tx, a: { institutionId: string; actorUserId: string }, m: Target, reason: string, now: Date) {
  const [before] = await tx.select({ idDocumentPath: memberships.idDocumentPath }).from(memberships).where(eq(memberships.id, m.id)).limit(1);
  await tx
    .update(memberships)
    .set({ status: "REJECTED", role: "MEMBER", memberNumber: `${ERASED_PREFIX}${randomBytes(6).toString("hex").toUpperCase()}`, idDocumentPath: null })
    .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, m.id)));
  await tx
    .update(guardianLinks)
    .set({ revokedAt: now, revokedBy: a.actorUserId })
    .where(and(eq(guardianLinks.institutionId, a.institutionId), isNull(guardianLinks.revokedAt), or(eq(guardianLinks.guardianMembershipId, m.id), eq(guardianLinks.studentMembershipId, m.id))));
  await tx
    .update(guardianInvites)
    .set({ revokedAt: now })
    .where(and(eq(guardianInvites.institutionId, a.institutionId), eq(guardianInvites.studentMembershipId, m.id), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt)));
  await tx
    .update(enrolments)
    .set({ status: "WITHDRAWN", withdrawnAt: now })
    .where(and(eq(enrolments.institutionId, a.institutionId), eq(enrolments.membershipId, m.id), eq(enrolments.status, "ACTIVE")));
  await recordAudit(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId, action: "privacy.member_erased", entityType: "membership", entityId: m.id, metadata: { reason } });
  return { idDocumentPath: before?.idDocumentPath ?? null };
}

/** Administrator-initiated erasure of one person's identifiers at this institution. */
export async function eraseMember(tx: Tx, a: { institutionId: string; actorUserId: string }, membershipId: string, reason: string, now: Date = new Date()) {
  const m = await loadTarget(tx, a.institutionId, membershipId);
  if (m.userId === a.actorUserId) throw new DomainError("CANNOT_ERASE_SELF", "You cannot erase your own record here. Use “Delete my account” on your profile.");
  if (m.memberNumber.startsWith(ERASED_PREFIX)) throw new DomainError("ALREADY_ERASED", "This person's record was already erased.");
  const blockers = await erasureBlockers(tx, a.institutionId, m);
  if (m.role === "ADMIN") blockers.unshift("they are an administrator; change their role first");
  if (blockers.length) throw new DomainError("ERASE_BLOCKED", `Cannot erase yet: ${blockers.join("; ")}.`);
  return eraseCore(tx, a, m, reason, now);
}

/**
 * The person deletes their own account. Every institution is checked first and nothing changes if any of them blocks it;
 * then each membership is erased and finally the account itself is made unrecognisable and unusable. Safe to run again after a failure.
 */
export async function deleteOwnAccount(db: Database, userId: string, now: Date = new Date()) {
  const mine = await withTenant(db, { institutionId: NIL_INSTITUTION, userId }, (tx) =>
    tx.select({ institutionId: memberships.institutionId, membershipId: memberships.id, institution: institutions.name }).from(memberships).innerJoin(institutions, eq(institutions.id, memberships.institutionId)).where(eq(memberships.userId, userId)),
  );

  const problems: string[] = [];
  for (const row of mine) {
    const blockers = await withTenant(db, { institutionId: row.institutionId, userId }, async (tx) => {
      const m = await loadTarget(tx, row.institutionId, row.membershipId);
      return m.memberNumber.startsWith(ERASED_PREFIX) ? [] : erasureBlockers(tx, row.institutionId, m);
    });
    if (blockers.length) problems.push(`${row.institution}: ${blockers.join("; ")}`);
  }
  if (problems.length) throw new DomainError("DELETE_BLOCKED", `Your account cannot be deleted yet. ${problems.join(". ")}.`);

  const idDocumentPaths: string[] = [];
  for (const row of mine) {
    await withTenant(db, { institutionId: row.institutionId, userId }, async (tx) => {
      const m = await loadTarget(tx, row.institutionId, row.membershipId);
      if (m.memberNumber.startsWith(ERASED_PREFIX)) return;
      const r = await eraseCore(tx, { institutionId: row.institutionId, actorUserId: userId }, m, "account deleted by the person", now);
      if (r.idDocumentPath) idDocumentPaths.push(r.idDocumentPath);
    });
  }

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ fullName: "Deleted user", email: `deleted-${userId}@invalid.example`, password: `!deleted-${randomBytes(24).toString("hex")}`, universityId: null, universityCard: null })
      .where(eq(users.id, userId));
    await tx.update(accountTokens).set({ usedAt: now }).where(and(eq(accountTokens.userId, userId), isNull(accountTokens.usedAt)));
  });
  return { idDocumentPaths };
}

