import { and, asc, eq, gt, lt, sql } from "drizzle-orm";
import { academicYears, classes, enrolments, memberships, subjects, timetableSlots, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { WEEKDAYS } from "@/lib/validations";

interface Actor {
  institutionId: string;
  actorUserId: string;
}

export interface SlotView {
  id: string;
  classId: string;
  className: string;
  subjectCode: string | null;
  subjectName: string | null;
  teacherName: string | null;
  weekday: number;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  room: string | null;
}

const hm = (t: string) => t.slice(0, 5);
const dayName = (n: number) => WEEKDAYS[n - 1] ?? `Day ${n}`;

/**
 * Adds a weekly session. Refuses a session that overlaps another session of the same class,
 * of the same teacher, or in the same room, within one academic year.
 * The checks run under a per-institution advisory lock so two concurrent saves cannot both pass.
 */
export async function addSlot(
  tx: Tx,
  a: Actor,
  v: { classId: string; weekday: number; startTime: string; endTime: string; room?: string },
) {
  const [cls] = await tx
    .select({ id: classes.id, name: classes.name, academicYearId: classes.academicYearId, teacherMembershipId: classes.teacherMembershipId })
    .from(classes)
    .where(and(eq(classes.institutionId, a.institutionId), eq(classes.id, v.classId)))
    .limit(1);
  if (!cls) throw new DomainError("NOT_FOUND", "Class not found.");

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"timetable:" + a.institutionId}))`);

  const room = v.room?.trim() || null;
  const overlapping = await tx
    .select({
      classId: classes.id,
      className: classes.name,
      teacherMembershipId: classes.teacherMembershipId,
      room: timetableSlots.room,
      startTime: timetableSlots.startTime,
      endTime: timetableSlots.endTime,
    })
    .from(timetableSlots)
    .innerJoin(classes, and(eq(classes.institutionId, timetableSlots.institutionId), eq(classes.id, timetableSlots.classId)))
    .where(
      and(
        eq(timetableSlots.institutionId, a.institutionId),
        eq(timetableSlots.weekday, v.weekday),
        eq(classes.academicYearId, cls.academicYearId),
        lt(timetableSlots.startTime, v.endTime),
        gt(timetableSlots.endTime, v.startTime),
      ),
    );

  for (const o of overlapping) {
    const when = `${dayName(v.weekday)} ${hm(o.startTime)}-${hm(o.endTime)}`;
    if (o.classId === cls.id) {
      throw new DomainError("TIMETABLE_CLASH", `${cls.name} already has a session that overlaps (${when}).`);
    }
    if (cls.teacherMembershipId && o.teacherMembershipId === cls.teacherMembershipId) {
      throw new DomainError("TIMETABLE_CLASH", `The teacher is already teaching ${o.className} on ${when}.`);
    }
    if (room && o.room && o.room.toLowerCase() === room.toLowerCase()) {
      throw new DomainError("TIMETABLE_CLASH", `Room ${o.room} is already used by ${o.className} on ${when}.`);
    }
  }

  const [row] = await tx
    .insert(timetableSlots)
    .values({ institutionId: a.institutionId, classId: cls.id, weekday: v.weekday, startTime: v.startTime, endTime: v.endTime, room })
    .returning({ id: timetableSlots.id });

  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "timetable.slot_added",
    entityType: "class",
    entityId: cls.id,
    metadata: { class: cls.name, day: dayName(v.weekday), start: v.startTime, end: v.endTime, room },
  });
  return row!;
}

export async function removeSlot(tx: Tx, a: Actor, slotId: string) {
  const [row] = await tx
    .delete(timetableSlots)
    .where(and(eq(timetableSlots.institutionId, a.institutionId), eq(timetableSlots.id, slotId)))
    .returning({ classId: timetableSlots.classId, weekday: timetableSlots.weekday, startTime: timetableSlots.startTime });
  if (!row) throw new DomainError("NOT_FOUND", "That session no longer exists.");
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "timetable.slot_removed",
    entityType: "class",
    entityId: row.classId,
    metadata: { day: dayName(row.weekday), start: row.startTime },
  });
}

const slotSelect = {
  id: timetableSlots.id,
  classId: classes.id,
  className: classes.name,
  subjectCode: subjects.code,
  subjectName: subjects.name,
  teacherName: users.fullName,
  weekday: timetableSlots.weekday,
  startTime: timetableSlots.startTime,
  endTime: timetableSlots.endTime,
  room: timetableSlots.room,
};

function baseQuery(tx: Tx) {
  return tx
    .select(slotSelect)
    .from(timetableSlots)
    .innerJoin(classes, and(eq(classes.institutionId, timetableSlots.institutionId), eq(classes.id, timetableSlots.classId)))
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .leftJoin(memberships, and(eq(memberships.institutionId, classes.institutionId), eq(memberships.id, classes.teacherMembershipId)))
    .leftJoin(users, eq(users.id, memberships.userId));
}

const normalise = (rows: SlotView[]): SlotView[] => rows.map((r) => ({ ...r, startTime: hm(r.startTime), endTime: hm(r.endTime) }));

export async function classSlots(tx: Tx, classId: string): Promise<SlotView[]> {
  return normalise(await baseQuery(tx).where(eq(classes.id, classId)).orderBy(asc(timetableSlots.weekday), asc(timetableSlots.startTime)));
}

/** Sessions of the classes this person studies in or teaches, for the current academic year. */
export async function myTimetable(tx: Tx, membershipId: string): Promise<{ studying: SlotView[]; teaching: SlotView[] }> {
  const order = [asc(timetableSlots.weekday), asc(timetableSlots.startTime)] as const;
  const studying = await baseQuery(tx)
    .innerJoin(enrolments, and(eq(enrolments.institutionId, classes.institutionId), eq(enrolments.classId, classes.id)))
    .where(and(eq(enrolments.membershipId, membershipId), eq(enrolments.status, "ACTIVE"), eq(academicYears.isCurrent, true)))
    .orderBy(...order);
  const teaching = await baseQuery(tx)
    .where(and(eq(classes.teacherMembershipId, membershipId), eq(academicYears.isCurrent, true)))
    .orderBy(...order);
  return { studying: normalise(studying), teaching: normalise(teaching) };
}

/** Groups sessions by weekday (1..7), keeping only days that have sessions. */
export function groupByDay(slots: SlotView[]): { weekday: number; name: string; slots: SlotView[] }[] {
  const days = new Map<number, SlotView[]>();
  for (const s of slots) days.set(s.weekday, [...(days.get(s.weekday) ?? []), s]);
  return [...days.entries()].sort((x, y) => x[0] - y[0]).map(([weekday, list]) => ({ weekday, name: dayName(weekday), slots: list }));
}
