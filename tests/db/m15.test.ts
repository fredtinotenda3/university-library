import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, classes, memberships, users } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, createSubject, enrol } from "@/modules/academics/service";
import { saveAttendance, type Marker } from "@/modules/academics/attendance";
import { createAssessment, saveMarks } from "@/modules/academics/grades";
import { addSlot, classSlots } from "@/modules/academics/timetable";
import { postAnnouncement } from "@/modules/announcements/service";
import { borrowBook } from "@/modules/library/service";
import { linkGuardian } from "@/modules/guardians/service";
import {
  deleteAcademicYear,
  deleteAssessment,
  deleteBook,
  deleteClass,
  deleteSubject,
  renameClass,
  setMemberActive,
  updateAcademicYear,
  updateAnnouncement,
  updateAssessment,
  updateGuardianRelationship,
  updateMember,
  updateSlot,
  updateSubject,
} from "@/modules/manage/service";
import { attendanceDaily, gradeDistribution, libraryOverview, performanceOverview } from "@/modules/reports/service";
import { DEFAULT_GRADE_SCALE, gradeFor } from "@/modules/academics/grade-calc";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeBook, makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
type W = { institutionId: string; userId: string };
let admin: W & { membershipId: string; role: "ADMIN" };
let teacher: Marker, other: Marker;
let kid: { userId: string; membershipId: string }, kid2: { userId: string; membershipId: string }, shared: { userId: string; membershipId: string };
let adminMarker: Marker;
const run = <T,>(w: W, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: W) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const a = () => act(admin);
const rejects = (p: Promise<unknown>, re: RegExp) => expect(p).rejects.toThrow(re);

let yearId = "", subjectId = "", clsId = "";

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "m15-a");
    B = await makeInstitution(db, "m15-b");
    const ad = await makePerson(db, A.id, { role: "ADMIN", number: "AD1", name: "Admin One" });
    admin = { institutionId: A.id, userId: ad.userId, membershipId: ad.membershipId, role: "ADMIN" };
    adminMarker = { ...admin };
    const tp = await makePerson(db, A.id, { role: "TEACHER", number: "T01", name: "Teacher One" });
    teacher = { institutionId: A.id, userId: tp.userId, membershipId: tp.membershipId, role: "TEACHER" };
    const op = await makePerson(db, A.id, { role: "TEACHER", number: "T02", name: "Teacher Two" });
    other = { institutionId: A.id, userId: op.userId, membershipId: op.membershipId, role: "TEACHER" };
    kid = await makePerson(db, A.id, { number: "S001", name: "Kid One" });
    kid2 = await makePerson(db, A.id, { number: "S002", name: "Kid Two" });
    shared = await makePerson(db, A.id, { number: "S003", name: "Shared Person" });
    // The same account also belongs to another institution.
    await db.insert(memberships).values({ userId: shared.userId, institutionId: B.id, role: "MEMBER", status: "APPROVED", memberNumber: "B-SH1" });
  });
  yearId = (await run(admin, (tx) => createAcademicYear(tx, a(), { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }))).id;
  subjectId = (await run(admin, (tx) => createSubject(tx, a(), { code: "MATH", name: "Mathematics" }))).id;
  clsId = (await run(admin, (tx) => createClass(tx, a(), { name: "Form 1A", academicYearId: yearId, subjectId, teacherMembershipId: teacher.membershipId }))).id;
  await run(admin, (tx) => enrol(tx, a(), { classId: clsId, membershipId: kid.membershipId }));
  await run(admin, (tx) => enrol(tx, a(), { classId: clsId, membershipId: kid2.membershipId }));
});
afterAll(async () => { await t.client.close(); });

describe("academic years", () => {
  it("edits name and dates, and refuses clashes and bad dates", async () => {
    const y2 = (await run(admin, (tx) => createAcademicYear(tx, a(), { name: "2027", startDate: "2027-01-01", endDate: "2027-12-31", isCurrent: false }))).id;
    await run(admin, (tx) => updateAcademicYear(tx, a(), { id: y2, name: "2027/28", startDate: "2027-01-10", endDate: "2028-01-10" }));
    await rejects(run(admin, (tx) => updateAcademicYear(tx, a(), { id: y2, name: "2026", startDate: "2027-01-01", endDate: "2027-12-31" })), /already exists/);
    await rejects(run(admin, (tx) => updateAcademicYear(tx, a(), { id: y2, name: "2027/28", startDate: "2027-06-01", endDate: "2027-01-01" })), /end date/);
  });

  it("deletes an empty year but not one that has classes", async () => {
    await rejects(run(admin, (tx) => deleteAcademicYear(tx, a(), yearId)), /1 class/);
    const y3 = (await run(admin, (tx) => createAcademicYear(tx, a(), { name: "2030", startDate: "2030-01-01", endDate: "2030-12-31", isCurrent: false }))).id;
    await run(admin, (tx) => deleteAcademicYear(tx, a(), y3));
    await rejects(run(admin, (tx) => deleteAcademicYear(tx, a(), y3)), /no longer exists/);
  });
});

describe("subjects and classes", () => {
  it("edits a subject, refuses a duplicate code, and refuses to delete one in use", async () => {
    const s2 = (await run(admin, (tx) => createSubject(tx, a(), { code: "ENG", name: "English" }))).id;
    await rejects(run(admin, (tx) => updateSubject(tx, a(), { id: s2, code: "MATH", name: "English" })), /already exists/);
    await run(admin, (tx) => updateSubject(tx, a(), { id: s2, code: "ENG1", name: "English Language" }));
    await rejects(run(admin, (tx) => deleteSubject(tx, a(), subjectId)), /1 class use it/);
    await run(admin, (tx) => deleteSubject(tx, a(), s2));
  });

  it("renames a class and clears or changes its subject", async () => {
    await run(admin, (tx) => renameClass(tx, a(), { id: clsId, name: "Form 1A Maths", subjectId }));
    const [c] = await run(admin, (tx) => tx.select().from(classes).where(eq(classes.id, clsId)));
    expect(c).toMatchObject({ name: "Form 1A Maths", subjectId });
    await run(admin, (tx) => renameClass(tx, a(), { id: clsId, name: "Form 1A" }));
    expect((await run(admin, (tx) => tx.select().from(classes).where(eq(classes.id, clsId))))[0]!.subjectId).toBeNull();
    await run(admin, (tx) => renameClass(tx, a(), { id: clsId, name: "Form 1A", subjectId }));
  });

  it("deletes only an empty class, removing its timetable with it", async () => {
    await rejects(run(admin, (tx) => deleteClass(tx, a(), clsId)), /2 enrolments/);
    const spare = (await run(admin, (tx) => createClass(tx, a(), { name: "Spare", academicYearId: yearId }))).id;
    await run(admin, (tx) => addSlot(tx, a(), { classId: spare, weekday: 5, startTime: "14:00", endTime: "14:40" }));
    await run(admin, (tx) => deleteClass(tx, a(), spare));
    expect(await run(admin, (tx) => classSlots(tx, spare))).toEqual([]);
    await rejects(run(admin, (tx) => renameClass(tx, a(), { id: spare, name: "Gone" })), /no longer exists/);
  });
});

describe("timetable sessions", () => {
  it("changes a session, and a clash leaves the original untouched", async () => {
    const s1 = (await run(admin, (tx) => addSlot(tx, a(), { classId: clsId, weekday: 1, startTime: "08:00", endTime: "08:40", room: "A1" }))).id;
    await run(admin, (tx) => addSlot(tx, a(), { classId: clsId, weekday: 2, startTime: "09:00", endTime: "09:40" }));
    await run(admin, (tx) => updateSlot(tx, a(), { id: s1, weekday: 3, startTime: "10:00", endTime: "10:40", room: "B2" }));
    expect((await run(admin, (tx) => classSlots(tx, clsId))).map((s) => `${s.weekday} ${s.startTime} ${s.room ?? ""}`.trim()).sort()).toEqual(["2 09:00", "3 10:00 B2"]);

    const s = (await run(admin, (tx) => classSlots(tx, clsId))).find((x) => x.weekday === 3)!;
    await rejects(run(admin, (tx) => updateSlot(tx, a(), { id: s.id, weekday: 2, startTime: "09:20", endTime: "10:00" })), /overlaps/);
    expect((await run(admin, (tx) => classSlots(tx, clsId))).some((x) => x.id !== undefined && x.weekday === 3 && x.startTime === "10:00")).toBe(true);
  });
});

describe("assessments", () => {
  let asId = "";
  it("edits, but not below a recorded mark, and not into another title", async () => {
    asId = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: clsId, title: "Test 1", kind: "TEST", maxScore: 50, weight: 20 }))).id;
    await run(teacher, (tx) => createAssessment(tx, teacher, { classId: clsId, title: "Test 2", kind: "TEST", maxScore: 50, weight: 20 }));
    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: asId, entries: [{ membershipId: kid.membershipId, score: 40 }] }));
    await rejects(run(teacher, (tx) => updateAssessment(tx, teacher, { id: asId, title: "Test 1", kind: "TEST", maxScore: 30, weight: 20 })), /40 is already recorded|already recorded/);
    await rejects(run(teacher, (tx) => updateAssessment(tx, teacher, { id: asId, title: "Test 2", kind: "TEST", maxScore: 50, weight: 20 })), /already has an assessment/);
    await run(teacher, (tx) => updateAssessment(tx, teacher, { id: asId, title: "Term 1 Test", kind: "EXAM", maxScore: 100, weight: 30, heldOn: "2026-03-10" }));
  });

  it("another teacher cannot change it; marks block deletion; an unmarked one can go", async () => {
    await rejects(run(other, (tx) => updateAssessment(tx, other, { id: asId, title: "Hacked", kind: "TEST", maxScore: 10, weight: 10 })), /./);
    await rejects(run(teacher, (tx) => deleteAssessment(tx, teacher, asId)), /1 mark/);
    const spare = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: clsId, title: "Spare", kind: "ASSIGNMENT", maxScore: 10, weight: 5 }))).id;
    await run(teacher, (tx) => deleteAssessment(tx, teacher, spare));
  });
});

describe("notices", () => {
  it("the author or an administrator can correct a notice; others cannot", async () => {
    const n = (await run(teacher, (tx) => postAnnouncement(tx, teacher, { classId: clsId, title: "Test on Friday", body: "Chapter 1" }))).id;
    await run(teacher, (tx) => updateAnnouncement(tx, teacher, { id: n, title: "Test on Monday", body: "Chapters 1 and 2" }));
    await run(admin, (tx) => updateAnnouncement(tx, adminMarker, { id: n, title: "Test on Monday", body: "Chapters 1 to 3" }));
    await rejects(run(other, (tx) => updateAnnouncement(tx, other, { id: n, title: "Nope", body: "Nope" })), /your own/);
    expect((await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "announcement.edited")))).length).toBe(2);
  });
});

describe("guardian relationship", () => {
  it("can be corrected", async () => {
    const mum = await t.asOwner((db) => makePerson(db, A.id, { number: "G01", name: "Parent" }));
    const link = await run(admin, (tx) => linkGuardian(tx, a(), { guardianMembershipId: mum.membershipId, studentMembershipId: kid.membershipId, relationship: "OTHER" }));
    await run(admin, (tx) => updateGuardianRelationship(tx, a(), { id: link.id, relationship: "MOTHER" }));
    await expectDbError(t.db.update((await import("@/database/schema")).guardianLinks).set({ studentMembershipId: kid2.membershipId }), /permission denied/i);
  });
});

describe("books", () => {
  it("deletes a book never borrowed, refuses one with loan history", async () => {
    const used = await t.asOwner((db) => makeBook(db, A.id, { title: "Used", totalCopies: 2 }));
    const fresh = await t.asOwner((db) => makeBook(db, A.id, { title: "Fresh" }));
    await run(admin, (tx) => borrowBook(tx, { institutionId: A.id, userId: kid.userId, bookId: used.id }));
    await rejects(run(admin, (tx) => deleteBook(tx, a(), used.id)), /1 loan record/);
    await run(admin, (tx) => deleteBook(tx, a(), fresh.id));
    await rejects(run(admin, (tx) => deleteBook(tx, a(), fresh.id)), /no longer exists/);
  });
});

describe("members", () => {
  it("changes name and ID number; refuses a taken number", async () => {
    await run(admin, (tx) => updateMember(tx, a(), { membershipId: kid.membershipId, fullName: "Kid Uno", memberNumber: "S101" }));
    expect((await t.asOwner((db) => db.select().from(users).where(eq(users.id, kid.userId))))[0]!.fullName).toBe("Kid Uno");
    await rejects(run(admin, (tx) => updateMember(tx, a(), { membershipId: kid.membershipId, fullName: "Kid Uno", memberNumber: "S002" })), /already has that ID/);
  });

  it("will not rename an account that belongs to another institution too", async () => {
    await rejects(run(admin, (tx) => updateMember(tx, a(), { membershipId: shared.membershipId, fullName: "Renamed", memberNumber: "S903" })), /more than one institution/);
    expect((await t.asOwner((db) => db.select().from(users).where(eq(users.id, shared.userId))))[0]!.fullName).toBe("Shared Person");
    // The failed change did not leave the ID number half-changed.
    const [m] = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.id, shared.membershipId)));
    expect(m!.memberNumber).toBe("S003");
  });

  it("deactivates and reactivates, never yourself or the last administrator", async () => {
    await run(admin, (tx) => setMemberActive(tx, a(), { membershipId: kid2.membershipId, active: false }));
    expect((await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.id, kid2.membershipId))))[0]!.status).toBe("REJECTED");
    await run(admin, (tx) => setMemberActive(tx, a(), { membershipId: kid2.membershipId, active: true }));
    expect((await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.id, kid2.membershipId))))[0]!.status).toBe("APPROVED");
    await rejects(run(admin, (tx) => setMemberActive(tx, a(), { membershipId: admin.membershipId, active: false })), /your own/);

    const second = await t.asOwner((db) => makePerson(db, A.id, { role: "ADMIN", number: "AD2", name: "Admin Two" }));
    const secondW = { institutionId: A.id, userId: second.userId };
    await run(secondW, (tx) => setMemberActive(tx, act(secondW), { membershipId: admin.membershipId, active: false })); // allowed: one admin remains (the second)
    await rejects(run(secondW, (tx) => setMemberActive(tx, act(secondW), { membershipId: second.membershipId, active: false })), /your own/);
    await run(secondW, (tx) => setMemberActive(tx, act(secondW), { membershipId: admin.membershipId, active: true }));
  });
});

describe("permissions of the restricted role", () => {
  it("can delete only the tables it was granted", async () => {
    const s = await import("@/database/schema");
    await expectDbError(t.db.delete(s.memberships), /permission denied/i);
    await expectDbError(t.db.delete(s.enrolments), /permission denied/i);
    await expectDbError(t.db.delete(s.auditLogs), /permission denied/i);
    await expectDbError(t.db.delete(s.feeCharges), /permission denied/i);
  });
  it("another institution's rows are out of reach", async () => {
    const bAdmin = await t.asOwner((db) => makePerson(db, B.id, { role: "ADMIN", number: "BAD" }));
    await rejects(run({ institutionId: B.id, userId: bAdmin.userId }, (tx) => deleteClass(tx, { institutionId: B.id, actorUserId: bAdmin.userId }, clsId)), /no longer exists/);
  });
});

describe("report figures", () => {
  it("attendance per day leaves out days with nothing counted and excludes excused sessions", async () => {
    await run(teacher, (tx) => saveAttendance(tx, teacher, { classId: clsId, date: "2026-03-16", today: "2026-03-18", entries: [{ membershipId: kid.membershipId, status: "PRESENT" }, { membershipId: kid2.membershipId, status: "ABSENT" }] }));
    await run(teacher, (tx) => saveAttendance(tx, teacher, { classId: clsId, date: "2026-03-17", today: "2026-03-18", entries: [{ membershipId: kid.membershipId, status: "EXCUSED" }, { membershipId: kid2.membershipId, status: "EXCUSED" }] }));
    expect(await run(admin, (tx) => attendanceDaily(tx, A.id, "2026-03-18", 30))).toEqual([{ date: "2026-03-16", rate: 50 }]);
  });

  it("grade spread counts each student once under the institution's scale", () => {
    const d = gradeDistribution([95, 82, 82, 40, null], DEFAULT_GRADE_SCALE);
    expect(d.reduce((s, x) => s + x.n, 0)).toBe(4); // the unmarked student is not counted
    const g = (p: number) => d.find((x) => x.grade === gradeFor(p, DEFAULT_GRADE_SCALE))!.n;
    expect(g(82)).toBeGreaterThanOrEqual(2);
    expect(g(40)).toBeGreaterThanOrEqual(1);
  });

  it("class results use marked students only", async () => {
    const p = await run(admin, (tx) => performanceOverview(tx, adminMarker));
    const c = p!.perClass.find((x) => x.name === "Form 1A")!;
    expect(c.students).toBe(1);
    expect(c.average).toBe(40); // 40 out of 100 after the edit above
  });

  it("library figures: loans this month, on loan now, nothing overdue yet", async () => {
    const l = await run(admin, (tx) => libraryOverview(tx, A.id, new Date().toISOString().slice(0, 10)));
    expect(l.monthly).toHaveLength(6);
    expect(l.monthly.at(-1)!.n).toBe(1);
    expect(l.active).toBe(1);
    expect(l.overdue).toBe(0);
    expect(l.top[0]).toMatchObject({ title: "Used", n: 1 });
  });
});
