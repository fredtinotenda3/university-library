import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { academicYears, auditLogs, classes, enrolments, subjects } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import {
  createAcademicYear,
  createClass,
  createSubject,
  enrol,
  getClassDetail,
  listClasses,
  myClasses,
  setCurrentAcademicYear,
  updateClass,
  withdraw,
} from "@/modules/academics/service";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string };
let B: { id: string };
let adminA: { userId: string; membershipId: string };
let teacher: { userId: string; membershipId: string };
let s1: { userId: string; membershipId: string };
let s2: { userId: string; membershipId: string };
let pending: { userId: string; membershipId: string };
let adminB: { userId: string; membershipId: string };

const inA = <T,>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: A.id, userId: adminA.userId }, fn);
const inB = <T,>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: B.id, userId: adminB.userId }, fn);
const actorA = () => ({ institutionId: A.id, actorUserId: adminA.userId });
const actorB = () => ({ institutionId: B.id, actorUserId: adminB.userId });

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a");
    B = await makeInstitution(db, "school-b");
    adminA = await makePerson(db, A.id, { role: "ADMIN", number: "A-ADMIN" });
    teacher = await makePerson(db, A.id, { number: "T-1" });
    s1 = await makePerson(db, A.id, { number: "S-1", name: "Student One" });
    s2 = await makePerson(db, A.id, { number: "S-2", name: "Student Two" });
    pending = await makePerson(db, A.id, { number: "P-1", status: "PENDING" });
    adminB = await makePerson(db, B.id, { role: "ADMIN", number: "B-ADMIN" });
  });
});
afterAll(async () => { await t.client.close(); });

describe("academic years", () => {
  it("keeps exactly one current year and audits changes", async () => {
    const y1 = await inA((tx) => createAcademicYear(tx, actorA(), { name: "2025", startDate: "2025-01-10", endDate: "2025-12-05", isCurrent: true }));
    const y2 = await inA((tx) => createAcademicYear(tx, actorA(), { name: "2026", startDate: "2026-01-12", endDate: "2026-12-04", isCurrent: true }));
    let rows = await inA((tx) => tx.select().from(academicYears).where(eq(academicYears.isCurrent, true)));
    expect(rows.map((r) => r.id)).toEqual([y2.id]);

    expect((await inA((tx) => setCurrentAcademicYear(tx, actorA(), y1.id))).changed).toBe(true);
    expect((await inA((tx) => setCurrentAcademicYear(tx, actorA(), y1.id))).changed).toBe(false);
    rows = await inA((tx) => tx.select().from(academicYears).where(eq(academicYears.isCurrent, true)));
    expect(rows.map((r) => r.id)).toEqual([y1.id]);

    const log = await inA((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "academic_year.current_set")));
    expect(log).toHaveLength(1);
  });

  it("rejects duplicate names and inverted dates", async () => {
    await expect(inA((tx) => createAcademicYear(tx, actorA(), { name: "2026", startDate: "2026-01-01", endDate: "2026-02-01", isCurrent: false })))
      .rejects.toMatchObject({ code: "NAME_TAKEN" });
    await expect(inA((tx) => createAcademicYear(tx, actorA(), { name: "bad", startDate: "2026-05-01", endDate: "2026-02-01", isCurrent: false })))
      .rejects.toMatchObject({ code: "INVALID_DATES" });
  });

  it("cannot make another institution's year current", async () => {
    const yB = await inB((tx) => createAcademicYear(tx, actorB(), { name: "2026", startDate: "2026-01-12", endDate: "2026-12-04", isCurrent: true }));
    await expect(inA((tx) => setCurrentAcademicYear(tx, actorA(), yB.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("subjects and classes", () => {
  let yearId: string;
  let subjectId: string;
  let classId: string;

  beforeAll(async () => {
    yearId = (await inA((tx) => tx.select().from(academicYears).where(eq(academicYears.name, "2026"))))[0]!.id;
    subjectId = (await inA((tx) => createSubject(tx, actorA(), { code: "MATH101", name: "Mathematics" }))).id;
  });

  it("rejects duplicate subject codes within an institution but allows them across institutions", async () => {
    await expect(inA((tx) => createSubject(tx, actorA(), { code: "MATH101", name: "Again" }))).rejects.toMatchObject({ code: "CODE_TAKEN" });
    await expect(inB((tx) => createSubject(tx, actorB(), { code: "MATH101", name: "Maths B" }))).resolves.toBeTruthy();
  });

  it("creates a class with subject, teacher and capacity", async () => {
    classId = (await inA((tx) => createClass(tx, actorA(), { name: "Form 1A", academicYearId: yearId, subjectId, teacherMembershipId: teacher.membershipId, capacity: 2 }))).id;
    const list = await inA((tx) => listClasses(tx, { yearId }));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Form 1A", subjectCode: "MATH101", teacherName: "Test Person", capacity: 2, enrolled: 0 });
  });

  it("rejects a duplicate class name in the same year", async () => {
    await expect(inA((tx) => createClass(tx, actorA(), { name: "Form 1A", academicYearId: yearId }))).rejects.toMatchObject({ code: "NAME_TAKEN" });
  });

  it("only accepts approved members of THIS institution as teacher", async () => {
    await expect(inA((tx) => createClass(tx, actorA(), { name: "X", academicYearId: yearId, teacherMembershipId: pending.membershipId }))).rejects.toMatchObject({ code: "INVALID_TEACHER" });
    await expect(inA((tx) => createClass(tx, actorA(), { name: "X", academicYearId: yearId, teacherMembershipId: adminB.membershipId }))).rejects.toMatchObject({ code: "INVALID_TEACHER" });
  });

  it("refuses references to another institution's year or subject", async () => {
    const yB = (await inB((tx) => tx.select().from(academicYears)))[0]!.id;
    const sB = (await inB((tx) => tx.select().from(subjects)))[0]!.id;
    await expect(inA((tx) => createClass(tx, actorA(), { name: "Y", academicYearId: yB }))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(inA((tx) => createClass(tx, actorA(), { name: "Y", academicYearId: yearId, subjectId: sB }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("enrols, enforces capacity, and reuses the row on re-enrolment", async () => {
    const e1 = await inA((tx) => enrol(tx, actorA(), { classId, membershipId: s1.membershipId }));
    await inA((tx) => enrol(tx, actorA(), { classId, membershipId: s2.membershipId }));
    await expect(inA((tx) => enrol(tx, actorA(), { classId, membershipId: s1.membershipId }))).rejects.toMatchObject({ code: "ALREADY_ENROLLED" });
    await expect(inA((tx) => enrol(tx, actorA(), { classId, membershipId: teacher.membershipId }))).rejects.toMatchObject({ code: "CLASS_FULL" });

    await inA((tx) => withdraw(tx, actorA(), e1.id));
    await expect(inA((tx) => withdraw(tx, actorA(), e1.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await inA((tx) => enrol(tx, actorA(), { classId, membershipId: teacher.membershipId }));

    // s1 comes back: class is full again (s2 + teacher), then room appears.
    await expect(inA((tx) => enrol(tx, actorA(), { classId, membershipId: s1.membershipId }))).rejects.toMatchObject({ code: "CLASS_FULL" });
    await inA((tx) => updateClass(tx, actorA(), { classId, teacherMembershipId: teacher.membershipId, capacity: 3 }));
    const back = await inA((tx) => enrol(tx, actorA(), { classId, membershipId: s1.membershipId }));
    expect(back.id).toBe(e1.id);
    const rows = await inA((tx) => tx.select().from(enrolments).where(and(eq(enrolments.classId, classId), eq(enrolments.membershipId, s1.membershipId))));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "ACTIVE", withdrawnAt: null });
  });

  it("will not enrol pending people or people from another institution", async () => {
    await expect(inA((tx) => enrol(tx, actorA(), { classId, membershipId: pending.membershipId }))).rejects.toMatchObject({ code: "INVALID_MEMBER" });
    await expect(inA((tx) => enrol(tx, actorA(), { classId, membershipId: adminB.membershipId }))).rejects.toMatchObject({ code: "INVALID_MEMBER" });
  });

  it("will not lower capacity below the number enrolled", async () => {
    await expect(inA((tx) => updateClass(tx, actorA(), { classId, capacity: 1 }))).rejects.toMatchObject({ code: "CAPACITY_TOO_LOW" });
  });

  it("shows the roster, and what a person studies or teaches", async () => {
    const d = await inA((tx) => getClassDetail(tx, classId));
    expect(d!.roster.map((r) => r.name).sort()).toEqual(["Student One", "Student Two", "Test Person"]);
    const mine = await inA((tx) => myClasses(tx, s1.membershipId));
    expect(mine.studying.map((c) => c.name)).toEqual(["Form 1A"]);
    expect(mine.teaching).toHaveLength(0);
    const asTeacher = await inA((tx) => myClasses(tx, teacher.membershipId));
    expect(asTeacher.teaching.map((c) => [c.name, c.enrolled])).toEqual([["Form 1A", 3]]);
  });
});

describe("tenant isolation of academic data (row level security)", () => {
  it("sees nothing without a tenant context", async () => {
    for (const table of [academicYears, subjects, classes, enrolments]) {
      expect(await t.db.select().from(table)).toHaveLength(0);
    }
  });

  it("institution B cannot read institution A's classes or enrolments", async () => {
    expect(await inB((tx) => tx.select().from(classes))).toHaveLength(0);
    expect(await inB((tx) => tx.select().from(enrolments))).toHaveLength(0);
  });

  it("cannot write a row for another institution", async () => {
    await expectDbError(
      inB((tx) => tx.insert(subjects).values({ institutionId: A.id, code: "HACK", name: "x" })),
      /row-level security/i,
    );
  });

  it("the composite foreign keys reject cross-institution references even for the owner", async () => {
    const [yearA, classA] = [
      (await t.asOwner((db) => db.select().from(academicYears).where(eq(academicYears.institutionId, A.id))))[0]!,
      (await t.asOwner((db) => db.select().from(classes).where(eq(classes.institutionId, A.id))))[0]!,
    ];
    await expectDbError(
      t.asOwner((db) => db.insert(classes).values({ institutionId: B.id, academicYearId: yearA.id, name: "sneaky" })),
      /foreign key/i,
    );
    await expectDbError(
      t.asOwner((db) => db.insert(enrolments).values({ institutionId: B.id, classId: classA.id, membershipId: adminB.membershipId })),
      /foreign key/i,
    );
  });

  it("the application role cannot delete academic data", async () => {
    // Subjects, classes, years, assessments and books can be deleted when unused (migration 0014); history cannot.
    await expectDbError(inA((tx) => tx.delete(enrolments)), /permission denied/i);
  });
});
