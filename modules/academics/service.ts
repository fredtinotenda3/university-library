import { and, asc, count, desc, eq, ne, sql } from "drizzle-orm";
import {
  academicYears,
  classes,
  enrolments,
  memberships,
  subjects,
  users,
} from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isCheckViolation, isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";

interface Actor {
  institutionId: string;
  actorUserId: string;
}

/* ------------------------------ Academic years ----------------------------- */

export async function listAcademicYears(tx: Tx) {
  return tx.select().from(academicYears).orderBy(desc(academicYears.startDate), asc(academicYears.name));
}

export async function createAcademicYear(
  tx: Tx,
  a: Actor,
  v: { name: string; startDate: string; endDate: string; isCurrent: boolean },
) {
  try {
    // Clear the old "current" first: a partial unique index allows only one.
    if (v.isCurrent) {
      await tx
        .update(academicYears)
        .set({ isCurrent: false })
        .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.isCurrent, true)));
    }
    const [row] = await tx
      .insert(academicYears)
      .values({ institutionId: a.institutionId, ...v })
      .returning({ id: academicYears.id });
    await recordAudit(tx, {
      institutionId: a.institutionId,
      actorUserId: a.actorUserId,
      action: "academic_year.created",
      entityType: "academic_year",
      entityId: row!.id,
      metadata: { name: v.name, current: v.isCurrent },
    });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "academic_years_institution_name_key")) {
      throw new DomainError("NAME_TAKEN", "An academic year with that name already exists.");
    }
    if (isCheckViolation(error, "academic_years_dates_ordered")) {
      throw new DomainError("INVALID_DATES", "The end date must be after the start date.");
    }
    throw error;
  }
}

export async function setCurrentAcademicYear(tx: Tx, a: Actor, id: string) {
  const [year] = await tx
    .select({ id: academicYears.id, name: academicYears.name, isCurrent: academicYears.isCurrent })
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, id)))
    .limit(1);
  if (!year) throw new DomainError("NOT_FOUND", "Academic year not found.");
  if (year.isCurrent) return { changed: false };

  await tx
    .update(academicYears)
    .set({ isCurrent: false })
    .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.isCurrent, true)));
  await tx
    .update(academicYears)
    .set({ isCurrent: true })
    .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, id)));
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "academic_year.current_set",
    entityType: "academic_year",
    entityId: id,
    metadata: { name: year.name },
  });
  return { changed: true };
}

/* --------------------------------- Subjects -------------------------------- */

export async function listSubjects(tx: Tx) {
  return tx.select().from(subjects).orderBy(asc(subjects.code));
}

export async function createSubject(tx: Tx, a: Actor, v: { code: string; name: string }) {
  try {
    const [row] = await tx
      .insert(subjects)
      .values({ institutionId: a.institutionId, ...v })
      .returning({ id: subjects.id });
    await recordAudit(tx, {
      institutionId: a.institutionId,
      actorUserId: a.actorUserId,
      action: "subject.created",
      entityType: "subject",
      entityId: row!.id,
      metadata: { code: v.code },
    });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "subjects_institution_code_key")) {
      throw new DomainError("CODE_TAKEN", "A subject with that code already exists.");
    }
    throw error;
  }
}

/* --------------------------------- Classes --------------------------------- */

async function assertTeacher(tx: Tx, institutionId: string, membershipId: string) {
  const [m] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.institutionId, institutionId),
        eq(memberships.id, membershipId),
        eq(memberships.status, "APPROVED"),
      ),
    )
    .limit(1);
  if (!m) throw new DomainError("INVALID_TEACHER", "Choose an approved member of this institution as teacher.");
}

export async function createClass(
  tx: Tx,
  a: Actor,
  v: { name: string; academicYearId: string; subjectId?: string; teacherMembershipId?: string; capacity?: number },
) {
  const [year] = await tx
    .select({ id: academicYears.id })
    .from(academicYears)
    .where(and(eq(academicYears.institutionId, a.institutionId), eq(academicYears.id, v.academicYearId)))
    .limit(1);
  if (!year) throw new DomainError("NOT_FOUND", "Academic year not found.");

  if (v.subjectId) {
    const [s] = await tx
      .select({ id: subjects.id })
      .from(subjects)
      .where(and(eq(subjects.institutionId, a.institutionId), eq(subjects.id, v.subjectId)))
      .limit(1);
    if (!s) throw new DomainError("NOT_FOUND", "Subject not found.");
  }
  if (v.teacherMembershipId) await assertTeacher(tx, a.institutionId, v.teacherMembershipId);

  try {
    const [row] = await tx
      .insert(classes)
      .values({
        institutionId: a.institutionId,
        name: v.name,
        academicYearId: v.academicYearId,
        subjectId: v.subjectId ?? null,
        teacherMembershipId: v.teacherMembershipId ?? null,
        capacity: v.capacity ?? null,
      })
      .returning({ id: classes.id });
    await recordAudit(tx, {
      institutionId: a.institutionId,
      actorUserId: a.actorUserId,
      action: "class.created",
      entityType: "class",
      entityId: row!.id,
      metadata: { name: v.name },
    });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "classes_year_name_key")) {
      throw new DomainError("NAME_TAKEN", "A class with that name already exists in this academic year.");
    }
    throw error;
  }
}

/** Locks the class row so concurrent enrolments cannot exceed its capacity. */
async function lockClass(tx: Tx, institutionId: string, classId: string) {
  const [row] = await tx
    .select({ id: classes.id, capacity: classes.capacity, name: classes.name })
    .from(classes)
    .where(and(eq(classes.institutionId, institutionId), eq(classes.id, classId)))
    .for("update")
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Class not found.");
  return row;
}

async function activeCount(tx: Tx, institutionId: string, classId: string) {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(enrolments)
    .where(
      and(
        eq(enrolments.institutionId, institutionId),
        eq(enrolments.classId, classId),
        eq(enrolments.status, "ACTIVE"),
      ),
    );
  return n;
}

export async function updateClass(
  tx: Tx,
  a: Actor,
  v: { classId: string; teacherMembershipId?: string; capacity?: number },
) {
  const cls = await lockClass(tx, a.institutionId, v.classId);
  if (v.teacherMembershipId) await assertTeacher(tx, a.institutionId, v.teacherMembershipId);
  if (v.capacity != null) {
    const active = await activeCount(tx, a.institutionId, v.classId);
    if (v.capacity < active) {
      throw new DomainError("CAPACITY_TOO_LOW", `${active} people are enrolled; capacity cannot be lower than that.`);
    }
  }
  await tx
    .update(classes)
    .set({ teacherMembershipId: v.teacherMembershipId ?? null, capacity: v.capacity ?? null })
    .where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, v.classId)));
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "class.updated",
    entityType: "class",
    entityId: v.classId,
    metadata: { name: cls.name },
  });
}

/* -------------------------------- Enrolment -------------------------------- */

export async function enrol(tx: Tx, a: Actor, v: { classId: string; membershipId: string }) {
  const cls = await lockClass(tx, a.institutionId, v.classId);

  const [member] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(
      and(
        eq(memberships.institutionId, a.institutionId),
        eq(memberships.id, v.membershipId),
        eq(memberships.status, "APPROVED"),
      ),
    )
    .limit(1);
  if (!member) throw new DomainError("INVALID_MEMBER", "Only approved members of this institution can be enrolled.");

  const [existing] = await tx
    .select({ id: enrolments.id, status: enrolments.status })
    .from(enrolments)
    .where(and(eq(enrolments.classId, v.classId), eq(enrolments.membershipId, v.membershipId)))
    .limit(1);
  if (existing?.status === "ACTIVE") {
    throw new DomainError("ALREADY_ENROLLED", "That person is already in this class.");
  }

  if (cls.capacity != null && (await activeCount(tx, a.institutionId, v.classId)) >= cls.capacity) {
    throw new DomainError("CLASS_FULL", "This class is full.");
  }

  let id: string;
  if (existing) {
    await tx
      .update(enrolments)
      .set({ status: "ACTIVE", withdrawnAt: null, enrolledAt: sql`now()` })
      .where(eq(enrolments.id, existing.id));
    id = existing.id;
  } else {
    const [row] = await tx
      .insert(enrolments)
      .values({ institutionId: a.institutionId, classId: v.classId, membershipId: v.membershipId })
      .returning({ id: enrolments.id });
    id = row!.id;
  }
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "enrolment.created",
    entityType: "enrolment",
    entityId: id,
    metadata: { class: cls.name },
  });
  return { id };
}

export async function withdraw(tx: Tx, a: Actor, enrolmentId: string) {
  const [row] = await tx
    .update(enrolments)
    .set({ status: "WITHDRAWN", withdrawnAt: sql`now()` })
    .where(
      and(
        eq(enrolments.institutionId, a.institutionId),
        eq(enrolments.id, enrolmentId),
        ne(enrolments.status, "WITHDRAWN"),
      ),
    )
    .returning({ id: enrolments.id });
  if (!row) throw new DomainError("NOT_FOUND", "Enrolment not found or already withdrawn.");
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "enrolment.withdrawn",
    entityType: "enrolment",
    entityId: row.id,
  });
}

/* --------------------------------- Queries --------------------------------- */

const activeEnrolments = sql<number>`(
  SELECT count(*)::int FROM ${enrolments}
  WHERE ${enrolments.classId} = ${classes.id} AND ${enrolments.status} = 'ACTIVE'
)`;

export interface ClassListItem {
  id: string;
  name: string;
  yearName: string;
  subjectId: string | null;
  subjectCode: string | null;
  subjectName: string | null;
  teacherName: string | null;
  capacity: number | null;
  enrolled: number;
}

export async function listClasses(tx: Tx, opts: { yearId?: string } = {}): Promise<ClassListItem[]> {
  return tx
    .select({
      id: classes.id,
      name: classes.name,
      yearName: academicYears.name,
      subjectId: classes.subjectId,
      subjectCode: subjects.code,
      subjectName: subjects.name,
      teacherName: users.fullName,
      capacity: classes.capacity,
      enrolled: activeEnrolments,
    })
    .from(classes)
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .leftJoin(memberships, and(eq(memberships.institutionId, classes.institutionId), eq(memberships.id, classes.teacherMembershipId)))
    .leftJoin(users, eq(users.id, memberships.userId))
    .where(opts.yearId ? eq(classes.academicYearId, opts.yearId) : undefined)
    .orderBy(desc(academicYears.startDate), asc(classes.name))
    .limit(500);
}

export async function getClassDetail(tx: Tx, classId: string) {
  const [cls] = await tx
    .select({
      id: classes.id,
      name: classes.name,
      capacity: classes.capacity,
      teacherMembershipId: classes.teacherMembershipId,
      yearName: academicYears.name,
      subjectCode: subjects.code,
      subjectName: subjects.name,
    })
    .from(classes)
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .where(eq(classes.id, classId))
    .limit(1);
  if (!cls) return null;

  const roster = await tx
    .select({
      enrolmentId: enrolments.id,
      membershipId: memberships.id,
      name: users.fullName,
      memberNumber: memberships.memberNumber,
      enrolledAt: enrolments.enrolledAt,
    })
    .from(enrolments)
    .innerJoin(memberships, and(eq(memberships.institutionId, enrolments.institutionId), eq(memberships.id, enrolments.membershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(enrolments.classId, classId), eq(enrolments.status, "ACTIVE")))
    .orderBy(asc(users.fullName));

  return { ...cls, roster };
}

/** Approved members of this institution, for teacher and enrolment pickers. */
export async function listPeople(tx: Tx) {
  return tx
    .select({ membershipId: memberships.id, name: users.fullName, memberNumber: memberships.memberNumber })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.status, "APPROVED"))
    .orderBy(asc(users.fullName))
    .limit(1000);
}

/** What the signed-in person studies and teaches. */
export async function myClasses(tx: Tx, membershipId: string) {
  const base = {
    id: classes.id,
    name: classes.name,
    yearName: academicYears.name,
    subjectCode: subjects.code,
    subjectName: subjects.name,
    teacherName: users.fullName,
  };
  const studying = await tx
    .select(base)
    .from(enrolments)
    .innerJoin(classes, and(eq(classes.institutionId, enrolments.institutionId), eq(classes.id, enrolments.classId)))
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .leftJoin(memberships, and(eq(memberships.institutionId, classes.institutionId), eq(memberships.id, classes.teacherMembershipId)))
    .leftJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(enrolments.membershipId, membershipId), eq(enrolments.status, "ACTIVE")))
    .orderBy(desc(academicYears.startDate), asc(classes.name));

  const teaching = await tx
    .select({ ...base, enrolled: activeEnrolments })
    .from(classes)
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .leftJoin(memberships, and(eq(memberships.institutionId, classes.institutionId), eq(memberships.id, classes.teacherMembershipId)))
    .leftJoin(users, eq(users.id, memberships.userId))
    .where(eq(classes.teacherMembershipId, membershipId))
    .orderBy(desc(academicYears.startDate), asc(classes.name));

  return { studying, teaching };
}
