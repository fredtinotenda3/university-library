import { and, asc, eq, sql } from "drizzle-orm";
import { attendanceRecords, classes, enrolments, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { daysBetween } from "@/platform/time";
import type { Role } from "@/platform/auth/permissions";
import type { AttendanceStatus } from "@/lib/validations";

/** Teachers may correct marks for this many days back; administrators have no limit. */
export const TEACHER_EDIT_WINDOW_DAYS = 14;

export interface Marker {
  institutionId: string;
  userId: string;
  membershipId: string;
  role: Role;
}

/** The class, if this person may record attendance for it. Administrators: any class. Teachers: only their own. */
export async function loadClassFor(tx: Tx, who: Marker, classId: string) {
  const [cls] = await tx
    .select({ id: classes.id, name: classes.name, teacherMembershipId: classes.teacherMembershipId })
    .from(classes)
    .where(and(eq(classes.institutionId, who.institutionId), eq(classes.id, classId)))
    .limit(1);
  if (!cls) throw new DomainError("NOT_FOUND", "Class not found.");
  if (who.role !== "ADMIN" && cls.teacherMembershipId !== who.membershipId) {
    throw new DomainError("NOT_YOUR_CLASS", "You are not the teacher of this class.");
  }
  return cls;
}

export interface SheetRow {
  membershipId: string;
  name: string;
  memberNumber: string;
  status: AttendanceStatus | null;
  note: string | null;
}

export async function getAttendanceSheet(tx: Tx, who: Marker, classId: string, date: string) {
  const cls = await loadClassFor(tx, who, classId);
  const rows = await tx
    .select({
      membershipId: memberships.id,
      name: users.fullName,
      memberNumber: memberships.memberNumber,
      status: attendanceRecords.status,
      note: attendanceRecords.note,
    })
    .from(enrolments)
    .innerJoin(memberships, and(eq(memberships.institutionId, enrolments.institutionId), eq(memberships.id, enrolments.membershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(
      attendanceRecords,
      and(
        eq(attendanceRecords.classId, enrolments.classId),
        eq(attendanceRecords.membershipId, enrolments.membershipId),
        eq(attendanceRecords.date, date),
      ),
    )
    .where(and(eq(enrolments.classId, classId), eq(enrolments.status, "ACTIVE")))
    .orderBy(asc(users.fullName));
  return { cls, rows: rows as SheetRow[] };
}

export async function saveAttendance(
  tx: Tx,
  who: Marker,
  v: { classId: string; date: string; today: string; entries: { membershipId: string; status: AttendanceStatus; note?: string }[] },
) {
  const cls = await loadClassFor(tx, who, v.classId);

  if (v.date > v.today) throw new DomainError("FUTURE_DATE", "You cannot record attendance for a future date.");
  if (who.role !== "ADMIN" && daysBetween(v.date, v.today) > TEACHER_EDIT_WINDOW_DAYS) {
    throw new DomainError("TOO_OLD", `Teachers can only change attendance from the last ${TEACHER_EDIT_WINDOW_DAYS} days. Ask an administrator.`);
  }

  const ids = new Set(v.entries.map((e) => e.membershipId));
  if (ids.size !== v.entries.length) throw new DomainError("DUPLICATE", "A person appears twice in this sheet.");

  const roster = await tx
    .select({ id: enrolments.membershipId })
    .from(enrolments)
    .where(and(eq(enrolments.classId, v.classId), eq(enrolments.status, "ACTIVE")));
  const active = new Set(roster.map((r) => r.id));
  if (v.entries.some((e) => !active.has(e.membershipId))) {
    throw new DomainError("INVALID_MEMBER", "Only people currently enrolled in this class can be marked.");
  }

  await tx
    .insert(attendanceRecords)
    .values(
      v.entries.map((e) => ({
        institutionId: who.institutionId,
        classId: v.classId,
        membershipId: e.membershipId,
        date: v.date,
        status: e.status,
        note: e.note ?? null,
        recordedBy: who.userId,
      })),
    )
    .onConflictDoUpdate({
      target: [attendanceRecords.classId, attendanceRecords.membershipId, attendanceRecords.date],
      set: {
        status: sql`excluded.status`,
        note: sql`excluded.note`,
        recordedBy: sql`excluded.recorded_by`,
        recordedAt: sql`now()`,
      },
    });

  const counts = { PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0 } satisfies Record<AttendanceStatus, number>;
  for (const e of v.entries) counts[e.status]++;
  await recordAudit(tx, {
    institutionId: who.institutionId,
    actorUserId: who.userId,
    action: "attendance.recorded",
    entityType: "class",
    entityId: v.classId,
    metadata: { class: cls.name, date: v.date, present: counts.PRESENT, absent: counts.ABSENT, late: counts.LATE, excused: counts.EXCUSED },
  });
  return counts;
}

export interface Tally {
  present: number;
  absent: number;
  late: number;
  excused: number;
  /** (present + late) / (present + late + absent). Excused days do not count against anyone. null = nothing marked. */
  rate: number | null;
}

const emptyTally = (): Tally => ({ present: 0, absent: 0, late: 0, excused: 0, rate: null });

export function finishTally(t: Tally): Tally {
  const denominator = t.present + t.late + t.absent;
  return { ...t, rate: denominator === 0 ? null : (t.present + t.late) / denominator };
}

function addTo(t: Tally, status: AttendanceStatus, n: number) {
  if (status === "PRESENT") t.present += n;
  else if (status === "ABSENT") t.absent += n;
  else if (status === "LATE") t.late += n;
  else t.excused += n;
}

/** Per student summary for one class (teacher view). */
export async function classAttendanceSummary(tx: Tx, who: Marker, classId: string) {
  await loadClassFor(tx, who, classId);
  const rows = await tx
    .select({
      membershipId: attendanceRecords.membershipId,
      status: attendanceRecords.status,
      n: sql<number>`count(*)::int`,
    })
    .from(attendanceRecords)
    .where(and(eq(attendanceRecords.institutionId, who.institutionId), eq(attendanceRecords.classId, classId)))
    .groupBy(attendanceRecords.membershipId, attendanceRecords.status);

  const byMember = new Map<string, Tally>();
  for (const r of rows) {
    const t = byMember.get(r.membershipId) ?? emptyTally();
    addTo(t, r.status, r.n);
    byMember.set(r.membershipId, t);
  }
  return new Map([...byMember].map(([k, t]) => [k, finishTally(t)]));
}

/** A person's own attendance per class (student view). */
export async function myAttendance(tx: Tx, membershipId: string) {
  const rows = await tx
    .select({
      classId: attendanceRecords.classId,
      status: attendanceRecords.status,
      n: sql<number>`count(*)::int`,
    })
    .from(attendanceRecords)
    .where(eq(attendanceRecords.membershipId, membershipId))
    .groupBy(attendanceRecords.classId, attendanceRecords.status);

  const byClass = new Map<string, Tally>();
  for (const r of rows) {
    const t = byClass.get(r.classId) ?? emptyTally();
    addTo(t, r.status, r.n);
    byClass.set(r.classId, t);
  }
  return new Map([...byClass].map(([k, t]) => [k, finishTally(t)]));
}
