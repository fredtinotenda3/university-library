import { and, count, eq, ne, sql } from "drizzle-orm";
import {
  academicYears,
  announcements,
  assessments,
  attendanceRecords,
  books,
  borrowRecords,
  classes,
  enrolments,
  guardianLinks,
  marks,
  memberships,
  subjects,
  timetableSlots,
  users,
} from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isCheckViolation, isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import type { Marker } from "@/modules/academics/attendance";
import { loadClassFor } from "@/modules/academics/attendance";
import { addSlot, removeSlot } from "@/modules/academics/timetable";

export interface Actor {
  institutionId: string;
  actorUserId: string;
}

const audit = (tx: Tx, a: Actor, action: string, entityType: string, entityId: string, metadata: Record<string, unknown>) =>
  recordAudit(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId, action, entityType, entityId, metadata });

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Turns "this row is still referenced" into a sentence a person can act on. */
const inUse = (what: string, why: string) => new DomainError("IN_USE", `${what} cannot be deleted because ${why}.`);

/* ------------------------------ Academic years ----------------------------- */

export async function updateAcademicYear(tx: Tx, a: Actor, v: { id: string; name: string; startDate: string; endDate: string }) {
  try {
    const [row] = await tx
      .update(academicYears)
      .set({ name: v.name, startDate: v.startDate, endDate: v.endDate })
      .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, v.id)))
      .returning({ id: academicYears.id });
    if (!row) throw new DomainError("NOT_FOUND", "That academic year no longer exists.");
  } catch (error) {
    if (isUniqueViolation(error, "academic_years_institution_name_key")) throw new DomainError("NAME_TAKEN", "An academic year with that name already exists.");
    if (isCheckViolation(error, "academic_years_dates_ordered")) throw new DomainError("BAD_DATES", "The end date must be after the start date.");
    throw error;
  }
  await audit(tx, a, "academic_year.updated", "academic_year", v.id, { name: v.name });
}

export async function deleteAcademicYear(tx: Tx, a: Actor, id: string) {
  const [y] = await tx
    .select({ name: academicYears.name, isCurrent: academicYears.isCurrent })
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, id)))
    .for("update")
    .limit(1);
  if (!y) throw new DomainError("NOT_FOUND", "That academic year no longer exists.");
  const [{ n }] = await tx.select({ n: count() }).from(classes).where(and(eq(classes.institutionId, a.institutionId), eq(classes.academicYearId, id)));
  if (n > 0) throw inUse(`${y.name}`, `it has ${plural(n, "class", "classes")}. Delete or move those first`);
  await tx.delete(academicYears).where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, id)));
  await audit(tx, a, "academic_year.deleted", "academic_year", id, { name: y.name });
}

/* --------------------------------- Subjects -------------------------------- */

export async function updateSubject(tx: Tx, a: Actor, v: { id: string; code: string; name: string }) {
  try {
    const [row] = await tx
      .update(subjects)
      .set({ code: v.code, name: v.name })
      .where(and(eq(subjects.institutionId, a.institutionId), eq(subjects.id, v.id)))
      .returning({ id: subjects.id });
    if (!row) throw new DomainError("NOT_FOUND", "That subject no longer exists.");
  } catch (error) {
    if (isUniqueViolation(error, "subjects_institution_code_key")) throw new DomainError("CODE_TAKEN", "A subject with that code already exists.");
    throw error;
  }
  await audit(tx, a, "subject.updated", "subject", v.id, { code: v.code });
}

export async function deleteSubject(tx: Tx, a: Actor, id: string) {
  const [s] = await tx
    .select({ code: subjects.code })
    .from(subjects)
    .where(and(eq(subjects.institutionId, a.institutionId), eq(subjects.id, id)))
    .for("update")
    .limit(1);
  if (!s) throw new DomainError("NOT_FOUND", "That subject no longer exists.");
  const [{ n }] = await tx.select({ n: count() }).from(classes).where(and(eq(classes.institutionId, a.institutionId), eq(classes.subjectId, id)));
  if (n > 0) throw inUse(s.code, `${plural(n, "class", "classes")} use it`);
  await tx.delete(subjects).where(and(eq(subjects.institutionId, a.institutionId), eq(subjects.id, id)));
  await audit(tx, a, "subject.deleted", "subject", id, { code: s.code });
}

/* --------------------------------- Classes --------------------------------- */

export async function renameClass(tx: Tx, a: Actor, v: { id: string; name: string; subjectId?: string }) {
  try {
    const [row] = await tx
      .update(classes)
      .set({ name: v.name, subjectId: v.subjectId ?? null })
      .where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, v.id)))
      .returning({ id: classes.id });
    if (!row) throw new DomainError("NOT_FOUND", "That class no longer exists.");
  } catch (error) {
    if (isUniqueViolation(error, "classes_year_name_key")) throw new DomainError("NAME_TAKEN", "This academic year already has a class with that name.");
    throw error;
  }
  await audit(tx, a, "class.renamed", "class", v.id, { name: v.name });
}

export async function deleteClass(tx: Tx, a: Actor, id: string) {
  const [c] = await tx
    .select({ name: classes.name })
    .from(classes)
    .where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, id)))
    .for("update")
    .limit(1);
  if (!c) throw new DomainError("NOT_FOUND", "That class no longer exists.");
  const n = async (t: typeof enrolments | typeof assessments | typeof attendanceRecords | typeof announcements) =>
    (await tx.select({ n: count() }).from(t).where(and(eq(t.institutionId, a.institutionId), eq(t.classId, id))))[0]!.n;
  const [people, tests, attendance, notices] = [await n(enrolments), await n(assessments), await n(attendanceRecords), await n(announcements)];
  const blockers = [
    people && plural(people, "enrolment"),
    tests && plural(tests, "assessment"),
    attendance && `${attendance} attendance records`,
    notices && plural(notices, "notice"),
  ].filter(Boolean);
  if (blockers.length) throw inUse(c.name, `it still has ${blockers.join(", ")}. Withdraw people and remove those first`);
  await tx.delete(timetableSlots).where(and(eq(timetableSlots.institutionId, a.institutionId), eq(timetableSlots.classId, id)));
  await tx.delete(classes).where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, id)));
  await audit(tx, a, "class.deleted", "class", id, { name: c.name });
}

/* ------------------------------- Timetable --------------------------------- */

/** Changes a session by removing it and adding the new version in the same transaction: the clash checks of a new session apply, and any failure leaves the old session untouched. */
export async function updateSlot(tx: Tx, a: Actor, v: { id: string; weekday: number; startTime: string; endTime: string; room?: string }) {
  const [old] = await tx
    .select({ classId: timetableSlots.classId })
    .from(timetableSlots)
    .where(and(eq(timetableSlots.institutionId, a.institutionId), eq(timetableSlots.id, v.id)))
    .limit(1);
  if (!old) throw new DomainError("NOT_FOUND", "That session no longer exists.");
  await removeSlot(tx, a, v.id);
  await addSlot(tx, a, { classId: old.classId, weekday: v.weekday, startTime: v.startTime, endTime: v.endTime, room: v.room });
}

/* ------------------------------- Assessments ------------------------------- */

export async function updateAssessment(
  tx: Tx,
  who: Marker,
  v: { id: string; title: string; kind: "TEST" | "EXAM" | "ASSIGNMENT"; maxScore: number; weight: number; heldOn?: string },
) {
  const [cur] = await tx
    .select({ classId: assessments.classId })
    .from(assessments)
    .where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, v.id)))
    .for("update")
    .limit(1);
  if (!cur) throw new DomainError("NOT_FOUND", "Assessment not found.");
  await loadClassFor(tx, who, cur.classId);

  const [{ top }] = await tx
    .select({ top: sql<string | null>`max(${marks.score})` })
    .from(marks)
    .where(and(eq(marks.institutionId, who.institutionId), eq(marks.assessmentId, v.id)));
  if (top != null && Number(top) > v.maxScore) {
    throw new DomainError("MAX_BELOW_MARKS", `A mark of ${Number(top)} is already recorded, so the maximum cannot be lower than that.`);
  }
  try {
    await tx
      .update(assessments)
      .set({ title: v.title, kind: v.kind, maxScore: v.maxScore.toFixed(2), weight: v.weight, heldOn: v.heldOn ?? null })
      .where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, v.id)));
  } catch (error) {
    if (isUniqueViolation(error, "assessments_class_title_key")) throw new DomainError("TITLE_TAKEN", "This class already has an assessment with that title.");
    throw error;
  }
  await audit(tx, { institutionId: who.institutionId, actorUserId: who.userId }, "assessment.updated", "assessment", v.id, { title: v.title });
}

export async function deleteAssessment(tx: Tx, who: Marker, id: string) {
  const [cur] = await tx
    .select({ classId: assessments.classId, title: assessments.title, isPublished: assessments.isPublished })
    .from(assessments)
    .where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, id)))
    .for("update")
    .limit(1);
  if (!cur) throw new DomainError("NOT_FOUND", "Assessment not found.");
  await loadClassFor(tx, who, cur.classId);
  const [{ n }] = await tx.select({ n: count() }).from(marks).where(and(eq(marks.institutionId, who.institutionId), eq(marks.assessmentId, id)));
  if (n > 0) throw inUse(cur.title, `${plural(n, "mark")} ${n === 1 ? "is" : "are"} recorded against it`);
  await tx.delete(assessments).where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, id)));
  await audit(tx, { institutionId: who.institutionId, actorUserId: who.userId }, "assessment.deleted", "assessment", id, { title: cur.title });
}

/* ------------------------------- Announcements ----------------------------- */

/** Administrators may correct any notice; authors their own. The audience (and anything already e-mailed) does not change. */
export async function updateAnnouncement(tx: Tx, who: Marker, v: { id: string; title: string; body: string }) {
  const [n] = await tx
    .select({ author: announcements.authorMembershipId, archivedAt: announcements.archivedAt })
    .from(announcements)
    .where(and(eq(announcements.institutionId, who.institutionId), eq(announcements.id, v.id)))
    .for("update")
    .limit(1);
  if (!n || n.archivedAt) throw new DomainError("NOT_FOUND", "That notice no longer exists.");
  if (who.role !== "ADMIN" && n.author !== who.membershipId) throw new DomainError("FORBIDDEN", "You can only edit your own notices.");
  await tx
    .update(announcements)
    .set({ title: v.title, body: v.body })
    .where(and(eq(announcements.institutionId, who.institutionId), eq(announcements.id, v.id)));
  await audit(tx, { institutionId: who.institutionId, actorUserId: who.userId }, "announcement.edited", "announcement", v.id, { title: v.title });
}

/* --------------------------------- Guardians ------------------------------- */

export async function updateGuardianRelationship(tx: Tx, a: Actor, v: { id: string; relationship: "MOTHER" | "FATHER" | "GUARDIAN" | "OTHER" }) {
  const [row] = await tx
    .update(guardianLinks)
    .set({ relationship: v.relationship })
    .where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.id, v.id), sql`${guardianLinks.revokedAt} is null`))
    .returning({ id: guardianLinks.id });
  if (!row) throw new DomainError("NOT_FOUND", "That link no longer exists.");
  await audit(tx, a, "guardian.relationship_changed", "guardian_link", v.id, { relationship: v.relationship });
}

/* ----------------------------------- Books --------------------------------- */

export async function deleteBook(tx: Tx, a: Actor, id: string) {
  const [b] = await tx
    .select({ title: books.title })
    .from(books)
    .where(and(eq(books.institutionId, a.institutionId), eq(books.id, id)))
    .for("update")
    .limit(1);
  if (!b) throw new DomainError("NOT_FOUND", "That book no longer exists.");
  const [{ n }] = await tx.select({ n: count() }).from(borrowRecords).where(and(eq(borrowRecords.institutionId, a.institutionId), eq(borrowRecords.bookId, id)));
  if (n > 0) throw inUse(`“${b.title}”`, `it has ${plural(n, "loan record")} in the history. Set its copies to 0 to retire it instead`);
  await tx.delete(books).where(and(eq(books.institutionId, a.institutionId), eq(books.id, id)));
  await audit(tx, a, "book.deleted", "book", id, { title: b.title });
}

/* ---------------------------------- Members -------------------------------- */

/**
 * How many institutions this person belongs to. Row level security only shows the current institution's memberships, so
 * the check briefly looks as the person themselves (the `self_read` policy shows a person their own memberships everywhere)
 * and then goes back to the administrator. Only a count leaves this function.
 */
async function institutionCount(tx: Tx, targetUserId: string, actorUserId: string) {
  await tx.execute(sql`select set_config('app.user_id', ${targetUserId}, true)`);
  try {
    const [row] = await tx.select({ n: count() }).from(memberships).where(eq(memberships.userId, targetUserId));
    return row!.n;
  } finally {
    await tx.execute(sql`select set_config('app.user_id', ${actorUserId}, true)`);
  }
}

export async function updateMember(tx: Tx, a: Actor, v: { membershipId: string; fullName: string; memberNumber: string }) {
  const [m] = await tx
    .select({ userId: memberships.userId, memberNumber: memberships.memberNumber })
    .from(memberships)
    .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, v.membershipId)))
    .for("update")
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", "That member no longer exists.");

  try {
    await tx.update(memberships).set({ memberNumber: v.memberNumber }).where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, v.membershipId)));
  } catch (error) {
    if (isUniqueViolation(error, "memberships_institution_number_key")) throw new DomainError("NUMBER_TAKEN", "Someone else already has that ID number.");
    throw error;
  }

  const [u] = await tx.select({ fullName: users.fullName }).from(users).where(eq(users.id, m.userId)).limit(1);
  let renamed = false;
  if (u && u.fullName !== v.fullName) {
    if ((await institutionCount(tx, m.userId, a.actorUserId)) > 1) {
      throw new DomainError("SHARED_ACCOUNT", "This person belongs to more than one institution, so only they can change their name. Their ID number was not changed either.");
    }
    await tx.update(users).set({ fullName: v.fullName }).where(eq(users.id, m.userId));
    renamed = true;
  }
  await audit(tx, a, "member.updated", "membership", v.membershipId, { renamed, numberChanged: m.memberNumber !== v.memberNumber });
}

/** Deactivating blocks sign-in to this institution (status becomes REJECTED); reactivating restores it. Nothing is deleted. */
export async function setMemberActive(tx: Tx, a: Actor, v: { membershipId: string; active: boolean }) {
  const [m] = await tx
    .select({ userId: memberships.userId, role: memberships.role, status: memberships.status })
    .from(memberships)
    .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, v.membershipId)))
    .for("update")
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", "That member no longer exists.");
  if (m.userId === a.actorUserId) throw new DomainError("SELF", "You cannot deactivate your own account.");
  const target = v.active ? "APPROVED" : "REJECTED";
  if (m.status === target) return;
  if (!v.active && m.role === "ADMIN") {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(memberships)
      .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.role, "ADMIN"), eq(memberships.status, "APPROVED"), ne(memberships.id, v.membershipId)));
    if (n < 1) throw new DomainError("LAST_ADMIN", "An institution must keep at least one active administrator.");
  }
  await tx
    .update(memberships)
    .set({ status: target, reviewedBy: a.actorUserId, reviewedAt: sql`now()` })
    .where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.id, v.membershipId)));
  await audit(tx, a, v.active ? "member.reactivated" : "member.deactivated", "membership", v.membershipId, { memberId: m.userId });
}
