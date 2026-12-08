import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, guardianLinks } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol } from "@/modules/academics/service";
import { saveAttendance, type Marker } from "@/modules/academics/attendance";
import { createAssessment, saveMarks, setPublished } from "@/modules/academics/grades";
import { addSlot } from "@/modules/academics/timetable";
import { billClass } from "@/modules/fees/service";
import { assertGuardianOf, linkGuardian, listLinks, myChildren, revokeLink, MAX_CHILDREN_PER_GUARDIAN } from "@/modules/guardians/service";
import { childFees, childOverview, childReport } from "@/modules/guardians/family";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
type W = { institutionId: string; userId: string };
let admin: W, adminB: W;
let mum: { membershipId: string }, dad: { membershipId: string }, stranger: { membershipId: string };
let kid1: { membershipId: string }, kid2: { membershipId: string }, pending: { membershipId: string }, bKid: { membershipId: string };
let teacher: Marker;

const run = <T,>(w: W, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: W) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const link = (g: string, s: string, rel = "MOTHER") => run(admin, (tx) => linkGuardian(tx, act(admin), { guardianMembershipId: g, studentMembershipId: s, relationship: rel }));

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "gd-a");
    B = await makeInstitution(db, "gd-b");
    admin = { institutionId: A.id, userId: (await makePerson(db, A.id, { role: "ADMIN", number: "AD" })).userId };
    adminB = { institutionId: B.id, userId: (await makePerson(db, B.id, { role: "ADMIN", number: "BAD" })).userId };
    const tp = await makePerson(db, A.id, { role: "TEACHER", number: "T1", name: "Mr Moyo" });
    teacher = { institutionId: A.id, userId: tp.userId, membershipId: tp.membershipId, role: "TEACHER" };
    mum = await makePerson(db, A.id, { number: "G1", name: "Mum" });
    dad = await makePerson(db, A.id, { number: "G2", name: "Dad" });
    stranger = await makePerson(db, A.id, { number: "G3", name: "Stranger" });
    kid1 = await makePerson(db, A.id, { number: "S1", name: "Kid One" });
    kid2 = await makePerson(db, A.id, { number: "S2", name: "Kid Two" });
    pending = await makePerson(db, A.id, { number: "P1", name: "Pending", status: "PENDING" });
    bKid = await makePerson(db, B.id, { number: "BK", name: "B Kid" });
  });
  const a = act(admin);
  const y = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  const cls = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: y.id, teacherMembershipId: teacher.membershipId }))).id;
  for (const k of [kid1, kid2]) await run(admin, (tx) => enrol(tx, a, { classId: cls, membershipId: k.membershipId }));
  await run(admin, (tx) => addSlot(tx, a, { classId: cls, weekday: 1, startTime: "08:00", endTime: "08:40" }));
  await run(teacher, (tx) => saveAttendance(tx, teacher, { classId: cls, date: "2026-03-17", today: "2026-03-18", entries: [{ membershipId: kid1.membershipId, status: "PRESENT" }, { membershipId: kid2.membershipId, status: "ABSENT" }] }));
  const as1 = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: cls, title: "Test 1", kind: "TEST", maxScore: 50, weight: 100 }))).id;
  const hidden = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: cls, title: "Exam", kind: "EXAM", maxScore: 100, weight: 100 }))).id;
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: as1, entries: [{ membershipId: kid1.membershipId, score: 40 }, { membershipId: kid2.membershipId, score: 10 }] }));
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: hidden, entries: [{ membershipId: kid1.membershipId, score: 1 }] }));
  await run(teacher, (tx) => setPublished(tx, teacher, as1, true));
  await run(admin, (tx) => billClass(tx, a, { classId: cls, title: "Tuition", currency: "USD", amountCents: 10000 }));
});
afterAll(async () => { await t.client.close(); });

describe("linking", () => {
  it("links an approved guardian to an approved student and audits it", async () => {
    await link(mum.membershipId, kid1.membershipId);
    await link(mum.membershipId, kid2.membershipId, "GUARDIAN");
    await link(dad.membershipId, kid1.membershipId, "FATHER");
    expect(await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "guardian.linked")))).toHaveLength(3);
    expect((await run(admin, (tx) => listLinks(tx, A.id))).map((l) => `${l.guardianName}>${l.studentName}`).sort()).toEqual(["Dad>Kid One", "Mum>Kid One", "Mum>Kid Two"]);
  });

  it("refuses duplicates, self-links, unapproved people and people from another institution", async () => {
    await expect(link(mum.membershipId, kid1.membershipId)).rejects.toMatchObject({ code: "ALREADY_LINKED" });
    await expect(link(kid1.membershipId, kid1.membershipId)).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(link(mum.membershipId, pending.membershipId)).rejects.toMatchObject({ code: "NOT_APPROVED" });
    await expect(link(pending.membershipId, kid1.membershipId)).rejects.toMatchObject({ code: "NOT_APPROVED" });
    await expect(link(mum.membershipId, bKid.membershipId)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("caps the number of students per guardian", async () => {
    const many = await t.asOwner(async (db) => {
      const out = [];
      for (let i = 0; i < MAX_CHILDREN_PER_GUARDIAN; i++) out.push(await makePerson(db, A.id, { number: `X${i}`, name: `X${i}` }));
      return out;
    });
    const g = await t.asOwner((db) => makePerson(db, A.id, { number: "GM", name: "Many" }));
    for (let i = 0; i < MAX_CHILDREN_PER_GUARDIAN; i++) await link(g.membershipId, many[i]!.membershipId);
    await expect(link(g.membershipId, kid1.membershipId)).rejects.toMatchObject({ code: "TOO_MANY" });
  });
});

describe("what a guardian can see", () => {
  it("lists only their own children", async () => {
    expect((await run(admin, (tx) => myChildren(tx, A.id, mum.membershipId))).map((c) => c.name)).toEqual(["Kid One", "Kid Two"]);
    expect((await run(admin, (tx) => myChildren(tx, A.id, dad.membershipId))).map((c) => c.name)).toEqual(["Kid One"]);
    expect(await run(admin, (tx) => myChildren(tx, A.id, stranger.membershipId))).toEqual([]);
  });

  it("shows a child's classes, attendance, timetable and fee balance", async () => {
    const o = await run(admin, (tx) => childOverview(tx, A.id, mum.membershipId, kid2.membershipId));
    expect(o.child.name).toBe("Kid Two");
    expect(o.classes[0]).toMatchObject({ name: "Form 1A", attendance: { absent: 1 } });
    expect(o.timetable).toHaveLength(1);
    expect(o.fees).toEqual([{ currency: "USD", charged: 10000, paid: 0, balance: 10000 }]);
  });

  it("shows only published results on the report", async () => {
    const r = await run(admin, (tx) => childReport(tx, A.id, dad.membershipId, kid1.membershipId));
    expect(r.classes[0]!.items.map((i) => i.title)).toEqual(["Test 1"]);
  });

  it("shows the fee statement", async () => {
    const f = await run(admin, (tx) => childFees(tx, A.id, dad.membershipId, kid1.membershipId));
    expect(f.statement.charges).toHaveLength(1);
  });

  it("refuses someone else's child (same answer as for a student that does not exist)", async () => {
    const fns: ((tx: Parameters<Parameters<typeof run>[1]>[0], inst: string, g: string, s: string) => Promise<unknown>)[] = [childOverview, childReport, childFees];
    for (const fn of fns) {
      await expect(run(admin, (tx) => fn(tx, A.id, dad.membershipId, kid2.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(run(admin, (tx) => fn(tx, A.id, stranger.membershipId, kid1.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    await expect(run(admin, (tx) => assertGuardianOf(tx, A.id, mum.membershipId, "6f1b0f62-5d1a-4d5e-9d63-884b658caf77"))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("does not make a guardian a guardian in another institution", async () => {
    await expect(run(adminB, (tx) => assertGuardianOf(tx, B.id, mum.membershipId, kid1.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("revoking", () => {
  it("removes access immediately, keeps history, audits, and allows re-linking", async () => {
    const [l] = (await run(admin, (tx) => listLinks(tx, A.id))).filter((x) => x.guardianName === "Dad");
    await run(admin, (tx) => revokeLink(tx, act(admin), l!.id));
    await expect(run(admin, (tx) => childReport(tx, A.id, dad.membershipId, kid1.membershipId))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await run(admin, (tx) => tx.select().from(guardianLinks).where(eq(guardianLinks.id, l!.id)))).toHaveLength(1);
    expect(await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "guardian.unlinked")))).toHaveLength(1);
    await expect(run(admin, (tx) => revokeLink(tx, act(admin), l!.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(run(adminB, (tx) => revokeLink(tx, act(adminB), l!.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await link(dad.membershipId, kid1.membershipId, "FATHER");
    expect(await run(admin, (tx) => myChildren(tx, A.id, dad.membershipId))).toHaveLength(1);
  });

  it("hides a child who is no longer an approved member", async () => {
    await t.asOwner((db) => db.execute(`update memberships set status = 'REJECTED' where id = '${kid2.membershipId}'`));
    expect((await run(admin, (tx) => myChildren(tx, A.id, mum.membershipId))).map((c) => c.name)).toEqual(["Kid One"]);
  });
});

describe("database guarantees", () => {
  it("cannot edit or delete a link, only revoke it", async () => {
    await expectDbError(run(admin, (tx) => tx.update(guardianLinks).set({ studentMembershipId: kid2.membershipId })), /permission denied/i);
    await expectDbError(run(admin, (tx) => tx.delete(guardianLinks)), /permission denied/i);
  });
  it("rejects bad relationship, self-link and cross-institution links directly", async () => {
    await expectDbError(t.asOwner((db) => db.insert(guardianLinks).values({ institutionId: A.id, guardianMembershipId: stranger.membershipId, studentMembershipId: kid1.membershipId, relationship: "COUSIN" })), /guardian_links_relationship/);
    await expectDbError(t.asOwner((db) => db.insert(guardianLinks).values({ institutionId: A.id, guardianMembershipId: kid1.membershipId, studentMembershipId: kid1.membershipId, relationship: "OTHER" })), /guardian_links_not_self/);
    await expectDbError(t.asOwner((db) => db.insert(guardianLinks).values({ institutionId: A.id, guardianMembershipId: stranger.membershipId, studentMembershipId: bKid.membershipId, relationship: "OTHER" })), /guardian_links_student_fk/);
  });
  it("hides other institutions' links", async () => {
    expect(await run(adminB, (tx) => tx.select().from(guardianLinks))).toHaveLength(0);
  });
});
