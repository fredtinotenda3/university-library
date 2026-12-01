import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { attendanceRecords, auditLogs } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol } from "@/modules/academics/service";
import {
  TEACHER_EDIT_WINDOW_DAYS,
  classAttendanceSummary,
  getAttendanceSheet,
  myAttendance,
  saveAttendance,
  type Marker,
} from "@/modules/academics/attendance";
import { addDays } from "@/platform/time";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

const TODAY = "2026-03-18";
let t: TestDb;
let A: { id: string };
let B: { id: string };
let admin: Marker, teacher: Marker, other: Marker, adminB: Marker;
let s1: { membershipId: string }, s2: { membershipId: string }, s3: { membershipId: string };
let classId: string, classB: string;

const mk = (p: { userId: string; membershipId: string }, inst: string, role: Marker["role"]): Marker => ({ institutionId: inst, userId: p.userId, membershipId: p.membershipId, role });
const run = <T,>(m: Marker, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: m.institutionId, userId: m.userId }, fn);
const save = (m: Marker, entries: { membershipId: string; status: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED"; note?: string }[], date = TODAY, cls = classId) =>
  run(m, (tx) => saveAttendance(tx, m, { classId: cls, date, today: TODAY, entries }));

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a");
    B = await makeInstitution(db, "school-b");
    admin = mk(await makePerson(db, A.id, { role: "ADMIN", number: "AD" }), A.id, "ADMIN");
    teacher = mk(await makePerson(db, A.id, { role: "TEACHER", number: "T1" }), A.id, "TEACHER");
    other = mk(await makePerson(db, A.id, { role: "TEACHER", number: "T2" }), A.id, "TEACHER");
    s1 = await makePerson(db, A.id, { number: "S1", name: "Alice" });
    s2 = await makePerson(db, A.id, { number: "S2", name: "Bob" });
    s3 = await makePerson(db, A.id, { number: "S3", name: "Carol" });
    adminB = mk(await makePerson(db, B.id, { role: "ADMIN", number: "BAD" }), B.id, "ADMIN");
  });
  const a = { institutionId: A.id, actorUserId: admin.userId };
  const year = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-01", isCurrent: true }));
  classId = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: year.id, teacherMembershipId: teacher.membershipId }))).id;
  for (const s of [s1, s2]) await run(admin, (tx) => enrol(tx, a, { classId, membershipId: s.membershipId }));

  const b = { institutionId: B.id, actorUserId: adminB.userId };
  const yB = await run(adminB, (tx) => createAcademicYear(tx, b, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-01", isCurrent: true }));
  classB = (await run(adminB, (tx) => createClass(tx, b, { name: "B1", academicYearId: yB.id }))).id;
});
afterAll(async () => { await t.client.close(); });

describe("recording attendance", () => {
  it("lets the assigned teacher mark the roster and re-save to correct it (one row per person per day)", async () => {
    await save(teacher, [{ membershipId: s1.membershipId, status: "ABSENT", note: "sick" }, { membershipId: s2.membershipId, status: "PRESENT" }]);
    await save(teacher, [{ membershipId: s1.membershipId, status: "LATE" }, { membershipId: s2.membershipId, status: "PRESENT" }]);

    const rows = await run(admin, (tx) => tx.select().from(attendanceRecords).where(and(eq(attendanceRecords.classId, classId), eq(attendanceRecords.date, TODAY))));
    expect(rows).toHaveLength(2);
    const alice = rows.find((r) => r.membershipId === s1.membershipId)!;
    expect(alice).toMatchObject({ status: "LATE", note: null, recordedBy: teacher.userId });

    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "attendance.recorded")));
    expect(log).toHaveLength(2);
    expect(log[1]!.metadata).toMatchObject({ date: TODAY, present: 1, late: 1, absent: 0 });
  });

  it("shows the saved marks on the sheet and 'not marked' for new dates", async () => {
    const today = await run(teacher, (tx) => getAttendanceSheet(tx, teacher, classId, TODAY));
    expect(today.rows.map((r) => [r.name, r.status])).toEqual([["Alice", "LATE"], ["Bob", "PRESENT"]]);
    const other = await run(teacher, (tx) => getAttendanceSheet(tx, teacher, classId, "2026-03-17"));
    expect(other.rows.every((r) => r.status === null)).toBe(true);
  });

  it("refuses a teacher who is not assigned to the class, but allows an administrator", async () => {
    await expect(save(other, [{ membershipId: s1.membershipId, status: "PRESENT" }])).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
    await expect(run(other, (tx) => getAttendanceSheet(tx, other, classId, TODAY))).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
    await expect(save(admin, [{ membershipId: s1.membershipId, status: "EXCUSED" }])).resolves.toBeTruthy();
  });

  it("refuses people who are not enrolled, duplicates, and other institutions' classes", async () => {
    await expect(save(teacher, [{ membershipId: s3.membershipId, status: "PRESENT" }])).rejects.toMatchObject({ code: "INVALID_MEMBER" });
    await expect(save(teacher, [{ membershipId: s1.membershipId, status: "PRESENT" }, { membershipId: s1.membershipId, status: "ABSENT" }])).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(save(admin, [{ membershipId: s1.membershipId, status: "PRESENT" }], TODAY, classB)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("refuses future dates, and lets only administrators edit old ones", async () => {
    await expect(save(teacher, [{ membershipId: s1.membershipId, status: "PRESENT" }], addDays(TODAY, 1))).rejects.toMatchObject({ code: "FUTURE_DATE" });
    const old = addDays(TODAY, -(TEACHER_EDIT_WINDOW_DAYS + 1));
    await expect(save(teacher, [{ membershipId: s1.membershipId, status: "PRESENT" }], old)).rejects.toMatchObject({ code: "TOO_OLD" });
    await expect(save(teacher, [{ membershipId: s1.membershipId, status: "PRESENT" }], addDays(TODAY, -TEACHER_EDIT_WINDOW_DAYS))).resolves.toBeTruthy();
    await expect(save(admin, [{ membershipId: s1.membershipId, status: "PRESENT" }], old)).resolves.toBeTruthy();
  });

  it("a withdrawn student can no longer be marked, but keeps their history", async () => {
    const a = { institutionId: A.id, actorUserId: admin.userId };
    await run(admin, (tx) => enrol(tx, a, { classId, membershipId: s3.membershipId }));
    await save(teacher, [{ membershipId: s3.membershipId, status: "ABSENT" }], addDays(TODAY, -2));
    const { withdraw } = await import("@/modules/academics/service");
    const enrolmentId = (await run(admin, (tx) => tx.query.enrolments.findFirst({ where: (e, { eq: e2 }) => e2(e.membershipId, s3.membershipId) })))!.id;
    await run(admin, (tx) => withdraw(tx, a, enrolmentId));
    await expect(save(teacher, [{ membershipId: s3.membershipId, status: "PRESENT" }])).rejects.toMatchObject({ code: "INVALID_MEMBER" });
    const mine = await run(admin, (tx) => myAttendance(tx, s3.membershipId));
    expect(mine.get(classId)).toMatchObject({ absent: 1 });
  });
});

describe("summaries", () => {
  it("computes the rate as (present+late)/(present+late+absent), ignoring excused", async () => {
    // Alice so far: TODAY=PRESENT (admin overwrote), -TEACHER_EDIT_WINDOW=PRESENT, old=PRESENT. Add absences and an excused day.
    await save(admin, [{ membershipId: s1.membershipId, status: "ABSENT" }], "2026-03-10");
    await save(admin, [{ membershipId: s1.membershipId, status: "EXCUSED" }], "2026-03-09");
    const sum = await run(teacher, (tx) => classAttendanceSummary(tx, teacher, classId));
    const alice = sum.get(s1.membershipId)!;
    expect(alice.absent).toBe(1);
    expect(alice.excused).toBe(2); // 03-09 and the administrator's mark today
    expect(alice.rate).toBeCloseTo((alice.present + alice.late) / (alice.present + alice.late + alice.absent));
  });

  it("a student sees only their own numbers; nothing marked means no rate", async () => {
    const bob = await run(admin, (tx) => myAttendance(tx, s2.membershipId));
    expect(bob.get(classId)!.present).toBeGreaterThan(0);
    const none = await run(admin, (tx) => myAttendance(tx, s3.membershipId));
    expect(none.size).toBe(1); // only the one historic mark
  });
});

describe("database guarantees", () => {
  it("is invisible across tenants and without tenant context", async () => {
    expect(await t.db.select().from(attendanceRecords)).toHaveLength(0);
    expect(await run(adminB, (tx) => tx.select().from(attendanceRecords))).toHaveLength(0);
  });
  it("cannot be written for another institution, and cannot be deleted by the app role", async () => {
    await expectDbError(
      run(adminB, (tx) => tx.insert(attendanceRecords).values({ institutionId: A.id, classId, membershipId: s1.membershipId, date: TODAY, status: "PRESENT" })),
      /row-level security/i,
    );
    await expectDbError(run(admin, (tx) => tx.delete(attendanceRecords)), /permission denied/i);
  });
  it("composite foreign keys block cross-institution marks even for the owner", async () => {
    await expectDbError(
      t.asOwner((db) => db.insert(attendanceRecords).values({ institutionId: B.id, classId, membershipId: adminB.membershipId, date: TODAY, status: "PRESENT" })),
      /foreign key/i,
    );
  });
});
