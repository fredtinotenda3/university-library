import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { assessments, auditLogs, marks } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol, withdraw } from "@/modules/academics/service";
import type { Marker } from "@/modules/academics/attendance";
import { classGradebook, createAssessment, getMarkSheet, listAssessments, myReport, saveMarks, setPublished } from "@/modules/academics/grades";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
let admin: Marker, teacher: Marker, other: Marker, adminB: Marker;
let s1: { membershipId: string; userId: string }, s2: { membershipId: string; userId: string }, s3: { membershipId: string; userId: string };
let classId: string, classB: string;

const mk = (p: { userId: string; membershipId: string }, inst: string, role: Marker["role"]): Marker => ({ institutionId: inst, userId: p.userId, membershipId: p.membershipId, role });
const run = <T,>(m: Marker, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: m.institutionId, userId: m.userId }, fn);
const mkAssessment = (m: Marker, title: string, max = 100, weight = 50, cls = classId) =>
  run(m, (tx) => createAssessment(tx, m, { classId: cls, title, kind: "TEST", maxScore: max, weight }));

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

describe("assessments", () => {
  it("lets the class teacher and administrators create them; not other teachers", async () => {
    await expect(mkAssessment(teacher, "Test 1", 50, 40)).resolves.toBeTruthy();
    await expect(mkAssessment(admin, "Exam", 100, 60)).resolves.toBeTruthy();
    await expect(mkAssessment(other, "Sneaky")).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
    await expect(mkAssessment(admin, "Elsewhere", 100, 50, classB)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("rejects duplicate titles within a class and audits creation", async () => {
    await expect(mkAssessment(teacher, "Test 1")).rejects.toMatchObject({ code: "TITLE_TAKEN" });
    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "assessment.created")));
    expect(log).toHaveLength(2);
  });
  it("lists them with the number marked", async () => {
    const list = await run(teacher, (tx) => listAssessments(tx, teacher, classId));
    expect(list.map((a) => [a.title, a.maxScore, a.marked, a.isPublished])).toEqual(expect.arrayContaining([["Test 1", 50, 0, false], ["Exam", 100, 0, false]]));
  });
});

describe("marks", () => {
  let test1: string, exam: string;
  beforeAll(async () => {
    const list = await run(teacher, (tx) => listAssessments(tx, teacher, classId));
    test1 = list.find((a) => a.title === "Test 1")!.id;
    exam = list.find((a) => a.title === "Exam")!.id;
  });

  it("saves marks, treats blank as no mark, and overwrites on re-save", async () => {
    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 40 }, { membershipId: s2.membershipId, score: null }] }));
    let sheet = await run(teacher, (tx) => getMarkSheet(tx, teacher, test1));
    expect(sheet.rows.map((r) => [r.name, r.score])).toEqual([["Alice", 40], ["Bob", null]]);

    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 42.5 }, { membershipId: s2.membershipId, score: 25 }] }));
    sheet = await run(teacher, (tx) => getMarkSheet(tx, teacher, test1));
    expect(sheet.rows.map((r) => r.score)).toEqual([42.5, 25]);
    expect(await run(admin, (tx) => tx.select().from(marks).where(eq(marks.assessmentId, test1)))).toHaveLength(2);
  });

  it("clearing a mark sets it back to none", async () => {
    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s2.membershipId, score: null }] }));
    const sheet = await run(teacher, (tx) => getMarkSheet(tx, teacher, test1));
    expect(sheet.rows.find((r) => r.name === "Bob")!.score).toBeNull();
    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s2.membershipId, score: 25 }] }));
  });

  it("refuses scores above the maximum, unenrolled people, duplicates and other teachers", async () => {
    await expect(run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 50.01 }] }))).rejects.toMatchObject({ code: "SCORE_TOO_HIGH" });
    await expect(run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s3.membershipId, score: 10 }] }))).rejects.toMatchObject({ code: "INVALID_MEMBER" });
    await expect(run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 1 }, { membershipId: s1.membershipId, score: 2 }] }))).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(run(other, (tx) => saveMarks(tx, other, { assessmentId: test1, entries: [{ membershipId: s1.membershipId, score: 1 }] }))).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
    await expect(run(other, (tx) => getMarkSheet(tx, other, test1))).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
  });

  it("the database itself refuses a score above the maximum (trigger), even for the owner", async () => {
    await expectDbError(
      t.asOwner((db) => db.insert(marks).values({ institutionId: A.id, assessmentId: test1, membershipId: s1.membershipId, score: "99.00" }).onConflictDoUpdate({ target: [marks.assessmentId, marks.membershipId], set: { score: "99.00" } })),
      /marks_score_exceeds_max/,
    );
  });

  it("hides marks from students until published, then shows only published ones", async () => {
    await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: exam, entries: [{ membershipId: s1.membershipId, score: 90 }, { membershipId: s2.membershipId, score: 60 }] }));
    expect(await run(admin, (tx) => myReport(tx, s1.membershipId))).toEqual([]);

    expect((await run(teacher, (tx) => setPublished(tx, teacher, test1, true))).changed).toBe(true);
    expect((await run(teacher, (tx) => setPublished(tx, teacher, test1, true))).changed).toBe(false);
    let report = await run(admin, (tx) => myReport(tx, s1.membershipId));
    expect(report).toHaveLength(1);
    expect(report[0]!.items.map((i) => i.title)).toEqual(["Test 1"]); // the exam is still hidden
    expect(report[0]!.percent).toBeCloseTo(85); // 42.5/50

    await run(teacher, (tx) => setPublished(tx, teacher, exam, true));
    report = await run(admin, (tx) => myReport(tx, s1.membershipId));
    // weights: Test 1 = 40 -> 0.85; Exam = 60 -> 0.90  => (0.85*40 + 0.90*60)/100 = 88%
    expect(report[0]!.percent).toBeCloseTo(88);
    expect(report[0]!.grade).toBe("A");

    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "assessment.published")));
    expect(log).toHaveLength(2);
  });

  it("an unpublished assessment disappears from the student's report again", async () => {
    await run(teacher, (tx) => setPublished(tx, teacher, exam, false));
    const report = await run(admin, (tx) => myReport(tx, s1.membershipId));
    expect(report[0]!.items.map((i) => i.title)).toEqual(["Test 1"]);
    await run(teacher, (tx) => setPublished(tx, teacher, exam, true));
  });

  it("builds the gradebook for the teacher, including unpublished marks", async () => {
    await run(teacher, (tx) => setPublished(tx, teacher, exam, false));
    const book = await run(teacher, (tx) => classGradebook(tx, teacher, classId));
    const alice = book.rows.find((r) => r.name === "Alice")!;
    expect(alice.scores[test1]).toBe(42.5);
    expect(alice.scores[exam]).toBe(90);
    expect(alice.percent).toBeCloseTo(88);
    expect(alice.grade).toBe("A");
  });

  it("a withdrawn student leaves the roster but no longer appears in the class report", async () => {
    const a = { institutionId: A.id, actorUserId: admin.userId };
    const enr = (await run(admin, (tx) => tx.query.enrolments.findFirst({ where: (e, { eq: e2 }) => e2(e.membershipId, s2.membershipId) })))!;
    await run(admin, (tx) => withdraw(tx, a, enr.id));
    expect(await run(admin, (tx) => myReport(tx, s2.membershipId))).toEqual([]);
    const book = await run(teacher, (tx) => classGradebook(tx, teacher, classId));
    expect(book.rows.map((r) => r.name)).toEqual(["Alice"]);
  });
});

describe("database guarantees", () => {
  it("is invisible across tenants and without a tenant context", async () => {
    expect(await t.db.select().from(assessments)).toHaveLength(0);
    expect(await t.db.select().from(marks)).toHaveLength(0);
    expect(await run(adminB, (tx) => tx.select().from(assessments))).toHaveLength(0);
    expect(await run(adminB, (tx) => tx.select().from(marks))).toHaveLength(0);
  });
  it("cannot be written for another institution or deleted by the app role", async () => {
    await expectDbError(
      run(adminB, (tx) => tx.insert(assessments).values({ institutionId: A.id, classId, title: "x", maxScore: "10" })),
      /row-level security/i,
    );
    await expectDbError(run(admin, (tx) => tx.delete(marks)), /permission denied/i);
    await expectDbError(run(admin, (tx) => tx.delete(assessments)), /permission denied/i);
  });
  it("composite foreign keys block cross-institution assessments even for the owner", async () => {
    await expectDbError(
      t.asOwner((db) => db.insert(assessments).values({ institutionId: B.id, classId, title: "cross", maxScore: "10" })),
      /foreign key/i,
    );
  });
  it("enforces score and weight ranges in the database", async () => {
    await expectDbError(t.asOwner((db) => db.insert(assessments).values({ institutionId: A.id, classId, title: "bad max", maxScore: "0" })), /assessments_max_score_range/);
    await expectDbError(t.asOwner((db) => db.insert(assessments).values({ institutionId: A.id, classId, title: "bad weight", maxScore: "10", weight: 0 })), /assessments_weight_range/);
  });
});
