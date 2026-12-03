import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, timetableSlots } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, createSubject, enrol, setCurrentAcademicYear } from "@/modules/academics/service";
import { addSlot, classSlots, myTimetable, removeSlot } from "@/modules/academics/timetable";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
let admin: { institutionId: string; userId: string }, adminB: { institutionId: string; userId: string };
let teacher1: { membershipId: string }, teacher2: { membershipId: string }, student: { membershipId: string };
let c1: string, c2: string, c3: string, cOtherYear: string, cB: string;

const run = <T,>(w: { institutionId: string; userId: string }, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: { institutionId: string; userId: string }) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const add = (classId: string, weekday: number, startTime: string, endTime: string, room?: string) =>
  run(admin, (tx) => addSlot(tx, act(admin), { classId, weekday, startTime, endTime, room }));

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "tt-a");
    B = await makeInstitution(db, "tt-b");
    const ad = await makePerson(db, A.id, { role: "ADMIN", number: "AD" });
    admin = { institutionId: A.id, userId: ad.userId };
    const adb = await makePerson(db, B.id, { role: "ADMIN", number: "BAD" });
    adminB = { institutionId: B.id, userId: adb.userId };
    teacher1 = await makePerson(db, A.id, { role: "TEACHER", number: "T1" });
    teacher2 = await makePerson(db, A.id, { role: "TEACHER", number: "T2" });
    student = await makePerson(db, A.id, { number: "S1" });
  });
  const a = act(admin);
  const y26 = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  const y25 = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2025", startDate: "2025-01-01", endDate: "2025-12-31", isCurrent: false }));
  const math = await run(admin, (tx) => createSubject(tx, a, { code: "MATH", name: "Mathematics" }));
  const mk = (name: string, year: string, teacher?: string) => run(admin, (tx) => createClass(tx, a, { name, academicYearId: year, subjectId: math.id, teacherMembershipId: teacher })).then((r) => r.id);
  c1 = await mk("Form 1A", y26.id, teacher1.membershipId);
  c2 = await mk("Form 1B", y26.id, teacher1.membershipId); // same teacher as c1
  c3 = await mk("Form 2A", y26.id, teacher2.membershipId);
  cOtherYear = await mk("Form 1A (2025)", y25.id, teacher1.membershipId);
  await run(admin, (tx) => enrol(tx, a, { classId: c1, membershipId: student.membershipId }));
  const yb = await run(adminB, (tx) => createAcademicYear(tx, act(adminB), { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  cB = (await run(adminB, (tx) => createClass(tx, act(adminB), { name: "Form 1A", academicYearId: yb.id }))).id;
});
afterAll(async () => { await t.client.close(); });

describe("adding sessions", () => {
  it("stores a session, normalises the room, and audits it", async () => {
    await add(c1, 1, "08:00", "08:40", "  Lab 1 ");
    const slots = await run(admin, (tx) => classSlots(tx, c1));
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ weekday: 1, startTime: "08:00", endTime: "08:40", room: "Lab 1", teacherName: expect.any(String) });
    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "timetable.slot_added")));
    expect(log).toHaveLength(1);
  });

  it("refuses an overlap within the same class, but allows back-to-back sessions", async () => {
    await expect(add(c1, 1, "08:30", "09:10")).rejects.toMatchObject({ code: "TIMETABLE_CLASH" });
    await add(c1, 1, "08:40", "09:20"); // touches the end of the first one: allowed
    await expect(add(c1, 1, "07:00", "08:01")).rejects.toMatchObject({ code: "TIMETABLE_CLASH" });
  });

  it("refuses the same teacher in two classes at the same time", async () => {
    await expect(add(c2, 1, "08:10", "08:50")).rejects.toThrow(/teacher is already teaching Form 1A/);
    await add(c2, 2, "08:10", "08:50"); // another day is fine
  });

  it("refuses the same room (case-insensitive) at the same time, but not another room", async () => {
    await expect(add(c3, 1, "08:00", "08:40", "lab 1")).rejects.toThrow(/Room Lab 1 is already used by Form 1A/);
    await add(c3, 1, "08:00", "08:40", "Lab 2");
    await add(c3, 3, "08:00", "08:40"); // no room: nothing to clash on
  });

  it("only compares sessions within the same academic year", async () => {
    await add(cOtherYear, 1, "08:00", "08:40", "Lab 1");
  });

  it("serialises concurrent clashing saves: exactly one wins", async () => {
    const results = await Promise.allSettled([add(c3, 5, "10:00", "11:00", "Hall"), add(c1, 5, "10:30", "11:30", "Hall")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it("refuses an unknown class and a class of another institution", async () => {
    await expect(add("6f1b0f62-5d1a-4d5e-9d63-884b658caf77", 1, "12:00", "13:00")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(add(cB, 1, "12:00", "13:00")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("database rules", () => {
  it("rejects bad weekday and reversed times even if the service is bypassed", async () => {
    await expectDbError(t.asOwner((db) => db.insert(timetableSlots).values({ institutionId: A.id, classId: c3, weekday: 8, startTime: "09:00", endTime: "10:00" })), /timetable_weekday_range/);
    await expectDbError(t.asOwner((db) => db.insert(timetableSlots).values({ institutionId: A.id, classId: c3, weekday: 4, startTime: "10:00", endTime: "09:00" })), /timetable_time_order/);
  });
  it("rejects the same class starting twice at the same time", async () => {
    await expectDbError(t.asOwner((db) => db.insert(timetableSlots).values({ institutionId: A.id, classId: c1, weekday: 1, startTime: "08:00", endTime: "08:10" })), /timetable_class_start_key/);
  });
  it("cannot reference a class in another institution", async () => {
    await expectDbError(t.asOwner((db) => db.insert(timetableSlots).values({ institutionId: A.id, classId: cB, weekday: 4, startTime: "09:00", endTime: "10:00" })), /timetable_class_fk/);
  });
  it("hides another institution's sessions", async () => {
    await run(adminB, (tx) => addSlot(tx, act(adminB), { classId: cB, weekday: 1, startTime: "08:00", endTime: "08:40" }));
    const mine = await run(admin, (tx) => tx.select().from(timetableSlots));
    expect(mine.every((s) => s.institutionId === A.id)).toBe(true);
    const theirs = await run(adminB, (tx) => tx.select().from(timetableSlots));
    expect(theirs).toHaveLength(1);
  });
});

describe("removing and viewing", () => {
  it("shows a student their class sessions and a teacher the classes they teach, for the current year only", async () => {
    const s = await run(admin, (tx) => myTimetable(tx, student.membershipId));
    expect(s.studying.map((x) => x.className)).toEqual(["Form 1A", "Form 1A"]);
    expect(s.teaching).toEqual([]);
    const tc = await run(admin, (tx) => myTimetable(tx, teacher1.membershipId));
    expect(tc.studying).toEqual([]);
    expect(tc.teaching.map((x) => x.className)).toEqual(["Form 1A", "Form 1A", "Form 1B"]); // the 2025 class is excluded
  });

  it("follows the current academic year when it changes", async () => {
    const y25 = (await run(admin, (tx) => tx.query.academicYears.findFirst({ where: (y, { eq: e }) => e(y.name, "2025") })))!;
    await run(admin, (tx) => setCurrentAcademicYear(tx, act(admin), y25.id));
    const tc = await run(admin, (tx) => myTimetable(tx, teacher1.membershipId));
    expect(tc.teaching.map((x) => x.className)).toEqual(["Form 1A (2025)"]);
  });

  it("removes a session, audits it, and refuses a second removal", async () => {
    const [slot] = await run(admin, (tx) => classSlots(tx, c1));
    await run(admin, (tx) => removeSlot(tx, act(admin), slot!.id));
    expect(await run(admin, (tx) => classSlots(tx, c1))).toHaveLength(1);
    expect(await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "timetable.slot_removed")))).toHaveLength(1);
    await expect(run(admin, (tx) => removeSlot(tx, act(admin), slot!.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("cannot remove another institution's session", async () => {
    const [theirs] = await run(adminB, (tx) => classSlots(tx, cB));
    await expect(run(admin, (tx) => removeSlot(tx, act(admin), theirs!.id))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await run(adminB, (tx) => classSlots(tx, cB))).toHaveLength(1);
  });
});
