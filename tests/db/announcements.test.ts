import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { announcements, auditLogs } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol } from "@/modules/academics/service";
import type { Marker } from "@/modules/academics/attendance";
import { archiveAnnouncement, feed, markAllRead, postAnnouncement, postableClasses, unreadCount } from "@/modules/announcements/service";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
let admin: Marker, teacher1: Marker, teacher2: Marker, alice: Marker, bob: Marker, adminB: Marker;
let c1: string, c2: string, cB: string;

const mk = (p: { userId: string; membershipId: string }, inst: string, role: Marker["role"]): Marker => ({ institutionId: inst, userId: p.userId, membershipId: p.membershipId, role });
const run = <T,>(m: Marker, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: m.institutionId, userId: m.userId }, fn);
const titles = async (m: Marker) => (await run(m, (tx) => feed(tx, m))).items.map((i) => i.title).sort();

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "an-a");
    B = await makeInstitution(db, "an-b");
    admin = mk(await makePerson(db, A.id, { role: "ADMIN", number: "AD", name: "Admin" }), A.id, "ADMIN");
    teacher1 = mk(await makePerson(db, A.id, { role: "TEACHER", number: "T1", name: "Mr Moyo" }), A.id, "TEACHER");
    teacher2 = mk(await makePerson(db, A.id, { role: "TEACHER", number: "T2" }), A.id, "TEACHER");
    alice = mk(await makePerson(db, A.id, { number: "S1", name: "Alice" }), A.id, "MEMBER");
    bob = mk(await makePerson(db, A.id, { number: "S2", name: "Bob" }), A.id, "MEMBER");
    adminB = mk(await makePerson(db, B.id, { role: "ADMIN", number: "BAD" }), B.id, "ADMIN");
  });
  const a = { institutionId: A.id, actorUserId: admin.userId };
  const y = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  c1 = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: y.id, teacherMembershipId: teacher1.membershipId }))).id;
  c2 = (await run(admin, (tx) => createClass(tx, a, { name: "Form 2A", academicYearId: y.id, teacherMembershipId: teacher2.membershipId }))).id;
  await run(admin, (tx) => enrol(tx, a, { classId: c1, membershipId: alice.membershipId }));
  await run(admin, (tx) => enrol(tx, a, { classId: c2, membershipId: bob.membershipId }));
  const yb = await run(adminB, (tx) => createAcademicYear(tx, { institutionId: B.id, actorUserId: adminB.userId }, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  cB = (await run(adminB, (tx) => createClass(tx, { institutionId: B.id, actorUserId: adminB.userId }, { name: "B1", academicYearId: yb.id }))).id;
});
afterAll(async () => { await t.client.close(); });

describe("posting", () => {
  it("lets an administrator post to everyone and to any class, and audits it", async () => {
    await run(admin, (tx) => postAnnouncement(tx, admin, { title: "Term dates", body: "School opens on 5 January." }));
    await run(admin, (tx) => postAnnouncement(tx, admin, { classId: c2, title: "Form 2A trip", body: "Bring a packed lunch." }));
    expect(await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "announcement.posted")))).toHaveLength(2);
  });

  it("lets a teacher post to their own class only, never to everyone", async () => {
    await run(teacher1, (tx) => postAnnouncement(tx, teacher1, { classId: c1, title: "Homework", body: "Chapter 3 exercises." }));
    await expect(run(teacher1, (tx) => postAnnouncement(tx, teacher1, { classId: c2, title: "Hijack", body: "x" }))).rejects.toMatchObject({ code: "NOT_YOUR_CLASS" });
    await expect(run(teacher1, (tx) => postAnnouncement(tx, teacher1, { title: "To all", body: "x" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses a class from another institution", async () => {
    await expect(run(admin, (tx) => postAnnouncement(tx, admin, { classId: cB, title: "Leak", body: "x" }))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("stores markup as plain text (rendering escapes it)", async () => {
    await run(admin, (tx) => postAnnouncement(tx, admin, { title: "Note", body: "<script>alert(1)</script>" }));
    const [row] = await run(admin, (tx) => tx.select().from(announcements).where(eq(announcements.title, "Note")));
    expect(row!.body).toBe("<script>alert(1)</script>");
  });
});

describe("who sees what", () => {
  it("shows everyone the institution-wide notices, and class notices only to that class's people", async () => {
    expect(await titles(alice)).toEqual(["Homework", "Note", "Term dates"]); // her class + all
    expect(await titles(bob)).toEqual(["Form 2A trip", "Note", "Term dates"]);
    expect(await titles(teacher1)).toEqual(["Homework", "Note", "Term dates"]);
    expect(await titles(teacher2)).toEqual(["Form 2A trip", "Note", "Term dates"]);
    expect((await titles(admin)).length).toBe(4);
  });

  it("does not show a withdrawn student the class notices", async () => {
    const e = (await run(admin, (tx) => tx.query.enrolments.findFirst({ where: (x, { eq: q }) => q(x.membershipId, bob.membershipId) })))!;
    const { withdraw } = await import("@/modules/academics/service");
    await run(admin, (tx) => withdraw(tx, { institutionId: A.id, actorUserId: admin.userId }, e.id));
    expect(await titles(bob)).toEqual(["Note", "Term dates"]);
  });

  it("never leaks across institutions", async () => {
    expect(await titles(adminB)).toEqual([]);
    expect(await run(adminB, (tx) => tx.select().from(announcements))).toHaveLength(0);
  });
});

describe("read tracking", () => {
  it("counts unread, marks all read idempotently, and counts only new ones afterwards", async () => {
    expect(await run(alice, (tx) => unreadCount(tx, alice))).toBe(3);
    expect(await run(alice, (tx) => markAllRead(tx, alice))).toBe(3);
    expect(await run(alice, (tx) => unreadCount(tx, alice))).toBe(0);
    expect(await run(alice, (tx) => markAllRead(tx, alice))).toBe(0);
    await run(admin, (tx) => postAnnouncement(tx, admin, { title: "Fresh", body: "New." }));
    expect(await run(alice, (tx) => unreadCount(tx, alice))).toBe(1);
    const items = (await run(alice, (tx) => feed(tx, alice))).items;
    expect(items.find((i) => i.title === "Fresh")!.read).toBe(false);
    expect(items.find((i) => i.title === "Term dates")!.read).toBe(true);
  });

  it("keeps each person's read state separate", async () => {
    expect(await run(teacher1, (tx) => unreadCount(tx, teacher1))).toBe(4);
  });
});

describe("archiving", () => {
  it("lets authors archive their own and administrators archive any, but not other teachers' notices", async () => {
    const homework = (await run(admin, (tx) => tx.select().from(announcements).where(eq(announcements.title, "Homework"))))[0]!;
    await expect(run(teacher2, (tx) => archiveAnnouncement(tx, teacher2, homework.id))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await run(teacher1, (tx) => archiveAnnouncement(tx, teacher1, homework.id));
    expect(await titles(alice)).not.toContain("Homework");
    const fresh = (await run(admin, (tx) => tx.select().from(announcements).where(eq(announcements.title, "Fresh"))))[0]!;
    await run(admin, (tx) => archiveAnnouncement(tx, admin, fresh.id));
    expect(await titles(alice)).not.toContain("Fresh");
    await expect(run(admin, (tx) => archiveAnnouncement(tx, admin, fresh.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(run(adminB, (tx) => archiveAnnouncement(tx, adminB, fresh.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("offers a teacher only their classes, an administrator all", async () => {
    expect((await run(teacher1, (tx) => postableClasses(tx, teacher1))).map((c) => c.name)).toEqual(["Form 1A"]);
    expect((await run(admin, (tx) => postableClasses(tx, admin))).map((c) => c.name)).toEqual(["Form 1A", "Form 2A"]);
  });
});

describe("database guarantees", () => {
  it("cannot edit or delete a notice, only archive it", async () => {
    // Only the wording can be corrected; who wrote it and who it is for cannot change.
    await expectDbError(run(admin, (tx) => tx.update(announcements).set({ authorMembershipId: admin.membershipId })), /permission denied/i);
    await expectDbError(run(admin, (tx) => tx.update(announcements).set({ classId: null })), /permission denied/i);
    await expectDbError(run(admin, (tx) => tx.delete(announcements)), /permission denied/i);
  });
  it("rejects empty or oversized content directly", async () => {
    await expectDbError(t.asOwner((db) => db.insert(announcements).values({ institutionId: A.id, title: "ok title", body: "   ", authorMembershipId: admin.membershipId })), /announcements_body_len/);
    await expectDbError(t.asOwner((db) => db.insert(announcements).values({ institutionId: A.id, title: "ok title", body: "x".repeat(5001), authorMembershipId: admin.membershipId })), /announcements_body_len/);
  });
  it("cannot reference an author or class of another institution", async () => {
    await expectDbError(t.asOwner((db) => db.insert(announcements).values({ institutionId: A.id, title: "ok title", body: "x", authorMembershipId: adminB.membershipId })), /announcements_author_fk/);
    await expectDbError(t.asOwner((db) => db.insert(announcements).values({ institutionId: A.id, classId: cB, title: "ok title", body: "x", authorMembershipId: admin.membershipId })), /announcements_class_fk/);
  });
});
