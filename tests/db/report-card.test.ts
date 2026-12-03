import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, institutions } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, createSubject, enrol } from "@/modules/academics/service";
import { saveAttendance, type Marker } from "@/modules/academics/attendance";
import { createAssessment, myReport, saveMarks, setPublished } from "@/modules/academics/grades";
import { getGradeScale, setGradeScale } from "@/modules/academics/grade-scale";
import { parseScaleText } from "@/modules/academics/grade-calc";
import { studentReportCard } from "@/modules/academics/report-card";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
let admin: Marker, teacher: Marker, adminB: Marker;
let s1: { membershipId: string }, s2: { membershipId: string };
let classId: string;

const mk = (p: { userId: string; membershipId: string }, inst: string, role: Marker["role"]): Marker => ({ institutionId: inst, userId: p.userId, membershipId: p.membershipId, role });
const run = <T,>(m: Marker, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: m.institutionId, userId: m.userId }, fn);

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a", { name: "Alpha College" });
    B = await makeInstitution(db, "school-b");
    admin = mk(await makePerson(db, A.id, { role: "ADMIN", number: "AD" }), A.id, "ADMIN");
    teacher = mk(await makePerson(db, A.id, { role: "TEACHER", number: "T1", name: "Mr Moyo" }), A.id, "TEACHER");
    s1 = await makePerson(db, A.id, { number: "S1", name: "Alice" });
    s2 = await makePerson(db, A.id, { number: "S2", name: "Bob" });
    adminB = mk(await makePerson(db, B.id, { role: "ADMIN", number: "BAD" }), B.id, "ADMIN");
  });
  const a = { institutionId: A.id, actorUserId: admin.userId };
  const year = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-01", isCurrent: true }));
  const subject = await run(admin, (tx) => createSubject(tx, a, { code: "MATH101", name: "Mathematics" }));
  classId = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: year.id, subjectId: subject.id, teacherMembershipId: teacher.membershipId }))).id;
  for (const s of [s1, s2]) await run(admin, (tx) => enrol(tx, a, { classId, membershipId: s.membershipId }));

  const test1 = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId, title: "Test 1", kind: "TEST", maxScore: 50, weight: 40 }))).id;
  const exam = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId, title: "Exam", kind: "EXAM", maxScore: 100, weight: 60 }))).id;
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 40 }, { membershipId: s2.membershipId, score: 20 }] }));
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: exam, entries: [{ membershipId: s1.membershipId, score: 90 }, { membershipId: s2.membershipId, score: 10 }] }));
  await run(teacher, (tx) => setPublished(tx, teacher, test1, true)); // exam stays hidden
  await run(teacher, (tx) =>
    saveAttendance(tx, teacher, { classId, date: "2026-03-17", today: "2026-03-18", entries: [{ membershipId: s1.membershipId, status: "PRESENT" }, { membershipId: s2.membershipId, status: "ABSENT" }] }),
  );
  // keep the exam id for the later test
  (globalThis as { __exam?: string }).__exam = exam;
});
afterAll(async () => { await t.client.close(); });

describe("grade scale", () => {
  it("falls back to the default when none is set", async () => {
    const g = await run(admin, (tx) => getGradeScale(tx, A.id));
    expect(g.isCustom).toBe(false);
    expect(g.scale.find((b) => b.min === 80)?.grade).toBe("A");
  });

  it("stores a custom scale, audits it, and drives results", async () => {
    const bands = parseScaleText("75 A\n65 B\n50 C\n40 D\n0 U");
    await run(admin, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: admin.userId }, bands));
    const g = await run(admin, (tx) => getGradeScale(tx, A.id));
    expect(g.isCustom).toBe(true);
    expect(g.scale[0]).toEqual({ min: 75, grade: "A" });

    // Alice: Test 1 = 40/50 = 80% -> A (both scales). Bob: 20/50 = 40% -> "D" on the custom scale, "E" on the default.
    const bob = await run(admin, (tx) => myReport(tx, s2.membershipId, g.scale));
    expect(bob[0]!.percent).toBeCloseTo(40);
    expect(bob[0]!.grade).toBe("D");
    expect((await run(admin, (tx) => myReport(tx, s2.membershipId)))[0]!.grade).toBe("E");

    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "grade_scale.updated")));
    expect(log).toHaveLength(1);
    expect(String(log[0]!.metadata && (log[0]!.metadata as { scale: string }).scale)).toContain("75 A");
  });

  it("resets to the default", async () => {
    await run(admin, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: admin.userId }, null));
    expect((await run(admin, (tx) => getGradeScale(tx, A.id))).isCustom).toBe(false);
  });

  it("refuses an invalid scale before touching the database", async () => {
    await expect(run(admin, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: admin.userId }, [{ min: 50, grade: "A" }, { min: 40, grade: "B" }]))).rejects.toThrow(/start at 0/);
  });

  it("falls back to the default if a malformed value somehow got stored", async () => {
    await t.asOwner((db) => db.update(institutions).set({ gradeScale: [{ min: 50, grade: "A" }, { min: 10, grade: "B" }] }).where(eq(institutions.id, A.id)));
    expect((await run(admin, (tx) => getGradeScale(tx, A.id))).isCustom).toBe(false);
    await t.asOwner((db) => db.update(institutions).set({ gradeScale: null }).where(eq(institutions.id, A.id)));
  });

  it("the database rejects a scale of the wrong shape", async () => {
    await expectDbError(t.asOwner((db) => db.update(institutions).set({ gradeScale: [{ min: 0, grade: "U" }] }).where(eq(institutions.id, A.id))), /institutions_grade_scale_shape/);
  });

  it("one institution cannot change another's scale", async () => {
    await run(adminB, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: adminB.userId }, null)).catch(() => undefined);
    await run(adminB, (tx) => tx.update(institutions).set({ gradeScale: parseScaleText("0 X\n50 Y") }).where(eq(institutions.id, A.id)));
    expect((await t.asOwner((db) => db.select({ g: institutions.gradeScale }).from(institutions).where(eq(institutions.id, A.id))))[0]!.g).toBeNull();
  });

  it("the app role can set the scale but still not other protected columns", async () => {
    await expectDbError(run(admin, (tx) => tx.update(institutions).set({ slug: "hijack" }).where(eq(institutions.id, A.id))), /permission denied/i);
  });
});

describe("report card", () => {
  it("contains only published results, with subject, teacher and attendance", async () => {
    const card = await run(admin, (tx) => studentReportCard(tx, A.id, s1.membershipId));
    expect(card.institutionName).toBe("Alpha College");
    expect(card.student).toEqual({ name: "Alice", memberNumber: "S1" });
    expect(card.classes).toHaveLength(1);
    const c = card.classes[0]!;
    expect(c).toMatchObject({ className: "Form 1A", yearName: "2026", subjectCode: "MATH101", teacherName: "Mr Moyo" });
    expect(c.items.map((i) => i.title)).toEqual(["Test 1"]); // the unpublished exam is not on the card
    expect(c.percent).toBeCloseTo(80);
    expect(c.grade).toBe("A");
    expect(c.attendance).toMatchObject({ present: 1, absent: 0, rate: 1 });
  });

  it("includes attendance for a student who missed a day, and uses the institution's scale", async () => {
    await run(admin, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: admin.userId }, parseScaleText("75 A\n65 B\n50 C\n40 D\n0 U")));
    const card = await run(admin, (tx) => studentReportCard(tx, A.id, s2.membershipId));
    expect(card.classes[0]!.grade).toBe("D");
    expect(card.classes[0]!.attendance).toMatchObject({ absent: 1, rate: 0 });
    expect(card.scale[0]).toEqual({ min: 75, grade: "A" });
    await run(admin, (tx) => setGradeScale(tx, { institutionId: A.id, actorUserId: admin.userId }, null));
  });

  it("shows the exam once it is published", async () => {
    const exam = (globalThis as { __exam?: string }).__exam!;
    await run(teacher, (tx) => setPublished(tx, teacher, exam, true));
    const card = await run(admin, (tx) => studentReportCard(tx, A.id, s1.membershipId));
    expect(card.classes[0]!.items.map((i) => i.title).sort()).toEqual(["Exam", "Test 1"]);
    expect(card.classes[0]!.items).toHaveLength(2);
    expect(card.classes[0]!.percent).toBeCloseTo((80 * 40 + 90 * 60) / 100);
  });

  it("is not available for someone in another institution", async () => {
    await expect(run(adminB, (tx) => studentReportCard(tx, B.id, s1.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(run(admin, (tx) => studentReportCard(tx, A.id, adminB.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("an empty report is valid (nothing published yet)", async () => {
    const card = await run(admin, (tx) => studentReportCard(tx, A.id, teacher.membershipId));
    expect(card.classes).toEqual([]);
  });
});
