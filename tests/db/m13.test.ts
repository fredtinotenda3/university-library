import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, borrowRecords, enrolments, feePayments, guardianInvites, guardianLinks, memberships, users } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol } from "@/modules/academics/service";
import { saveAttendance, type Marker } from "@/modules/academics/attendance";
import { createAssessment, saveMarks, setPublished } from "@/modules/academics/grades";
import { chargeMember, recordPayment, voidPayment } from "@/modules/fees/service";
import { feeExport } from "@/modules/fees/export";
import { acceptInvite, hashInvite, INVITE_TTL_MS, issueInvite, listOpenInvites, MAX_OPEN_INVITES_PER_STUDENT, previewInvite, revokeInvite } from "@/modules/guardians/invites";
import { linkGuardian, myChildren } from "@/modules/guardians/service";
import { peekToken } from "@/platform/auth/tokens";
import { deleteOwnAccount, ERASED_PREFIX, eraseMember, exportMemberData } from "@/modules/privacy/service";
import { attendanceOverview, financeOverview, peopleOverview } from "@/modules/reports/service";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeBook, makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
type W = { institutionId: string; userId: string };
let admin: W, adminB: W, bursar: W;
let kid: { userId: string; membershipId: string }, kid2: { userId: string; membershipId: string }, bKid: { membershipId: string };
let teacher: Marker;
let cls = "";
const TODAY = "2026-03-18";
const NOW = new Date("2026-03-18T10:00:00Z");

const run = <T,>(w: W, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: W) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const emailOf = async (userId: string) => (await t.asOwner((db) => db.select({ e: users.email }).from(users).where(eq(users.id, userId))))[0]!.e;
const asUser = async (userId: string, inst = A.id): Promise<W> => ({ institutionId: inst, userId });

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "m13-a");
    B = await makeInstitution(db, "m13-b");
    admin = { institutionId: A.id, userId: (await makePerson(db, A.id, { role: "ADMIN", number: "AD1", name: "Admin One" })).userId };
    adminB = { institutionId: B.id, userId: (await makePerson(db, B.id, { role: "ADMIN", number: "BAD", name: "Admin B" })).userId };
    bursar = { institutionId: A.id, userId: (await makePerson(db, A.id, { role: "BURSAR", number: "BU1", name: "Bursar" })).userId };
    const tp = await makePerson(db, A.id, { role: "TEACHER", number: "T01", name: "Teacher" });
    teacher = { institutionId: A.id, userId: tp.userId, membershipId: tp.membershipId, role: "TEACHER" };
    kid = await makePerson(db, A.id, { number: "S001", name: "Kid One" });
    kid2 = await makePerson(db, A.id, { number: "S002", name: "Kid Two" });
    bKid = await makePerson(db, B.id, { number: "BK1", name: "B Kid" });
  });
  const a = act(admin);
  const y = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  cls = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: y.id, teacherMembershipId: teacher.membershipId, capacity: 30 }))).id;
  for (const k of [kid, kid2]) await run(admin, (tx) => enrol(tx, a, { classId: cls, membershipId: k.membershipId }));
  await run(teacher, (tx) => saveAttendance(tx, teacher, { classId: cls, date: "2026-03-17", today: TODAY, entries: [{ membershipId: kid.membershipId, status: "PRESENT" }, { membershipId: kid2.membershipId, status: "ABSENT" }] }));
  const pub = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: cls, title: "Test 1", kind: "TEST", maxScore: 50, weight: 100 }))).id;
  const hid = (await run(teacher, (tx) => createAssessment(tx, teacher, { classId: cls, title: "Secret", kind: "TEST", maxScore: 10, weight: 100 }))).id;
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: pub, entries: [{ membershipId: kid.membershipId, score: 40 }] }));
  await run(teacher, (tx) => saveMarks(tx, teacher, { assessmentId: hid, entries: [{ membershipId: kid.membershipId, score: 3 }] }));
  await run(teacher, (tx) => setPublished(tx, teacher, pub, true));
  // money: kid owes 50 USD (30 of it past due), kid2 paid in full; one voided payment; one ZWG charge
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: kid.membershipId, title: "Tuition", currency: "USD", amountCents: 10000, dueDate: "2026-02-01" }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: kid.membershipId, title: "Trip", currency: "USD", amountCents: 3000, dueDate: "2026-06-01" }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: kid2.membershipId, title: "Tuition", currency: "USD", amountCents: 10000, dueDate: "2026-02-01" }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: kid2.membershipId, title: "Uniform", currency: "ZWG", amountCents: 500000 }));
  await run(admin, (tx) => recordPayment(tx, a, { membershipId: kid.membershipId, currency: "USD", amountCents: 8000, method: "CASH", receivedOn: "2026-03-01", today: TODAY }));
  await run(admin, (tx) => recordPayment(tx, a, { membershipId: kid2.membershipId, currency: "USD", amountCents: 10000, method: "CASH", receivedOn: "2026-02-10", today: TODAY }));
  const bad = await run(admin, (tx) => recordPayment(tx, a, { membershipId: kid2.membershipId, currency: "USD", amountCents: 999, method: "CASH", receivedOn: "2026-03-02", today: TODAY }));
  const [p] = await run(admin, (tx) => tx.select({ id: feePayments.id }).from(feePayments).where(eq(feePayments.receiptNumber, 3)));
  await run(admin, (tx) => voidPayment(tx, a, p!.id, "Entered twice"));
  void bad;
});
afterAll(async () => { await t.client.close(); });

describe("bursar role in the database", () => {
  it("can be stored on a membership", async () => {
    const [m] = await t.asOwner((db) => db.select({ role: memberships.role }).from(memberships).where(eq(memberships.userId, bursar.userId)));
    expect(m!.role).toBe("BURSAR");
  });
});

describe("fee exports", () => {
  const exp = (kind: "balances" | "payments" | "charges", o: { from?: string; to?: string } = {}) => run(bursar, (tx) => feeExport(tx, act(bursar), kind, { ...o, today: TODAY }));

  it("lists balances per person and currency without mixing currencies, voided money excluded", async () => {
    const f = await exp("balances");
    expect(f.filename).toBe("fees-balances-2026-03-18.csv");
    expect(f.rows[0]).toEqual(["Name", "ID number", "Currency", "Charged", "Paid", "Balance (positive = owes)"]);
    expect(f.rows.slice(1)).toEqual([
      ["Kid One", "S001", "USD", "130.00", "80.00", "50.00"],
      ["Kid Two", "S002", "USD", "100.00", "100.00", "0.00"],
      ["Kid Two", "S002", "ZWG", "5000.00", "0.00", "5000.00"],
    ]);
  });

  it("lists payments with the voided one marked and filters by date", async () => {
    const all = await exp("payments");
    expect(all.rows.slice(1).map((r) => [r[0], r[8]])).toEqual([[2, "OK"], [1, "OK"], [3, "VOIDED"]]);
  });

  it("filters payments by date range and rejects bad ranges", async () => {
    const feb = await exp("payments", { from: "2026-02-01", to: "2026-02-28" });
    expect(feb.rows).toHaveLength(2);
    expect(feb.rows[1]![2]).toBe("Kid Two");
    await expect(exp("payments", { from: "2026-03-05", to: "2026-03-01" })).rejects.toMatchObject({ code: "INVALID_DATE" });
    await expect(exp("payments", { from: "yesterday" })).rejects.toMatchObject({ code: "INVALID_DATE" });
  });

  it("lists charges and audits every export", async () => {
    const c = await exp("charges");
    expect(c.rows).toHaveLength(5);
    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "fees.exported")));
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log[0]!.metadata).toMatchObject({ kind: expect.any(String), rows: expect.any(Number) });
  });

  it("never shows another institution's money", async () => {
    const other = await run(adminB, (tx) => feeExport(tx, act(adminB), "balances", { today: TODAY }));
    expect(other.rows).toHaveLength(1);
  });
});

describe("parent invitations", () => {
  it("creates an account for a new parent, invites them, and records only a hash", async () => {
    const issued = await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email: "new.mum@example.test", fullName: "New Mum", relationship: "MOTHER" }, NOW));
    expect(issued.passwordToken).not.toBeNull();
    expect(await peekToken(t.db, issued.passwordToken!, NOW)).toMatchObject({ purpose: "INVITE" });
    const [u] = await t.asOwner((db) => db.select().from(users).where(eq(users.email, "new.mum@example.test")));
    expect(u!.password.startsWith("$2")).toBe(false);
    const [row] = await t.asOwner((db) => db.select().from(guardianInvites).where(eq(guardianInvites.email, "new.mum@example.test")));
    expect(row!.tokenHash).toBe(hashInvite(issued.token));
    expect(row!.tokenHash).not.toBe(issued.token);
    expect(row!.expiresAt.getTime() - NOW.getTime()).toBe(INVITE_TTL_MS);
  });

  it("only the invited address can accept; the link works once and then shows the child", async () => {
    const issued = await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email: "new.mum@example.test", relationship: "MOTHER" }, NOW));
    const [mum] = await t.asOwner((db) => db.select({ id: users.id }).from(users).where(eq(users.email, "new.mum@example.test")));
    const mumW = await asUser(mum!.id);
    const stranger = await asUser(kid2.userId);

    expect(await run(stranger, (tx) => previewInvite(tx, stranger.userId, issued.token, NOW))).toEqual({ state: "wrong_account" });
    await expect(run(stranger, (tx) => acceptInvite(tx, { institutionId: A.id, userId: stranger.userId, token: issued.token }, NOW))).rejects.toMatchObject({ code: "INVITE_WRONG_ACCOUNT" });
    expect(await run(mumW, (tx) => previewInvite(tx, mum!.id, issued.token, NOW))).toMatchObject({ state: "ok", studentName: "Kid One" });

    await run(mumW, (tx) => acceptInvite(tx, { institutionId: A.id, userId: mum!.id, token: issued.token }, NOW));
    const [m] = await t.asOwner((db) => db.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, mum!.id)));
    expect((await run(admin, (tx) => myChildren(tx, A.id, m!.id))).map((c) => c.name)).toEqual(["Kid One"]);
    await expect(run(mumW, (tx) => acceptInvite(tx, { institutionId: A.id, userId: mum!.id, token: issued.token }, NOW))).rejects.toMatchObject({ code: "INVITE_INVALID" });
    const actions = (await run(admin, (tx) => tx.select({ a: auditLogs.action }).from(auditLogs))).map((r) => r.a);
    expect(actions).toEqual(expect.arrayContaining(["guardian.invited", "guardian.linked", "guardian.invite_accepted"]));
  });

  it("refuses expired, removed, replaced and malformed links", async () => {
    const dad = await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid2.membershipId, email: "dad@example.test", fullName: "Dad Moyo", relationship: "FATHER" }, NOW));
    const [d] = await t.asOwner((db) => db.select({ id: users.id }).from(users).where(eq(users.email, "dad@example.test")));
    const w = await asUser(d!.id);
    const accept = (token: string, at = NOW) => run(w, (tx) => acceptInvite(tx, { institutionId: A.id, userId: d!.id, token }, at));

    await expect(accept(dad.token, new Date(NOW.getTime() + INVITE_TTL_MS + 1000))).rejects.toMatchObject({ code: "INVITE_INVALID" });
    await expect(accept("short")).rejects.toMatchObject({ code: "INVITE_INVALID" });
    await expect(accept("a".repeat(43))).rejects.toMatchObject({ code: "INVITE_INVALID" });

    const second = await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid2.membershipId, email: "dad@example.test", relationship: "FATHER" }, NOW));
    await expect(accept(dad.token)).rejects.toMatchObject({ code: "INVITE_INVALID" }); // replaced by the newer one
    const open = await run(admin, (tx) => listOpenInvites(tx, A.id, NOW));
    const mine = open.find((i) => i.email === "dad@example.test")!;
    await run(admin, (tx) => revokeInvite(tx, act(admin), mine.id, NOW));
    await expect(accept(second.token)).rejects.toMatchObject({ code: "INVITE_INVALID" });
    await expect(run(admin, (tx) => revokeInvite(tx, act(admin), mine.id, NOW))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("keeps the invitation open if linking fails, and blocks people who are not approved", async () => {
    const [pend] = await t.asOwner(async (db) => {
      const p = await makePerson(db, A.id, { number: "PEND1", status: "PENDING" });
      return [p];
    });
    const email = await emailOf(pend!.userId);
    const inv = await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email, relationship: "OTHER" }, NOW));
    const w = await asUser(pend!.userId);
    await expect(run(w, (tx) => acceptInvite(tx, { institutionId: A.id, userId: pend!.userId, token: inv.token }, NOW))).rejects.toMatchObject({ code: "NOT_APPROVED" });
    const [row] = await t.asOwner((db) => db.select().from(guardianInvites).where(eq(guardianInvites.tokenHash, hashInvite(inv.token))));
    expect(row!.acceptedAt).toBeNull();
  });

  it("validates who can be invited", async () => {
    await expect(run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email: "nobody@example.test", relationship: "MOTHER" }, NOW))).rejects.toMatchObject({ code: "NAME_REQUIRED" });
    const kidEmail = await emailOf(kid.userId);
    await expect(run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email: kidEmail, relationship: "MOTHER" }, NOW))).rejects.toMatchObject({ code: "INVALID_LINK" });
    await expect(run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: bKid.membershipId, email: "x@example.test", fullName: "Some One", relationship: "MOTHER" }, NOW))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: kid.membershipId, email: "new.mum@example.test", relationship: "MOTHER" }, NOW))).rejects.toMatchObject({ code: "ALREADY_LINKED" });
  });

  it("caps open invitations per student", async () => {
    const s = await t.asOwner((db) => makePerson(db, A.id, { number: "CAP01", name: "Cap Kid" }));
    for (let i = 0; i < MAX_OPEN_INVITES_PER_STUDENT; i++) {
      await run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: s.membershipId, email: `cap${i}@example.test`, fullName: `Cap Parent ${i}`, relationship: "GUARDIAN" }, NOW));
    }
    await expect(run(admin, (tx) => issueInvite(tx, act(admin), { studentMembershipId: s.membershipId, email: "cap-extra@example.test", fullName: "Cap Extra", relationship: "GUARDIAN" }, NOW))).rejects.toMatchObject({ code: "TOO_MANY" });
  });

  it("is isolated per institution and the app role can only accept or revoke", async () => {
    expect(await run(adminB, (tx) => listOpenInvites(tx, B.id, NOW))).toEqual([]);
    await expectDbError(t.db.update(guardianInvites).set({ email: "x@y.z" }), /permission denied/i);
    await expectDbError(t.db.delete(guardianInvites), /permission denied/i);
  });
});

describe("data export", () => {
  it("includes published results only, names no other person, and is audited", async () => {
    const data = await run(admin, (tx) => exportMemberData(tx, act(admin), kid.membershipId, NOW));
    expect(data.person).toMatchObject({ fullName: "Kid One", memberNumber: "S001" });
    expect(data.publishedResults.map((r) => r.assessment)).toEqual(["Test 1"]);
    expect(data.classEnrolments.map((c) => c.class)).toEqual(["Form 1A"]);
    expect(data.attendance).toHaveLength(1);
    expect(data.feeCharges).toHaveLength(2);
    expect(JSON.stringify(data)).not.toMatch(/Kid Two|New Mum|Admin One/);
    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "privacy.exported")));
    expect(log).toHaveLength(1);
  });
  it("refuses people from another institution", async () => {
    await expect(run(admin, (tx) => exportMemberData(tx, act(admin), bKid.membershipId, NOW))).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("erasure", () => {
  it("is refused while fees are owed, books are out, they teach, or they are the last admin", async () => {
    await expect(run(admin, (tx) => eraseMember(tx, act(admin), kid.membershipId, "request", NOW))).rejects.toMatchObject({ code: "ERASE_BLOCKED", message: expect.stringMatching(/owe USD 50\.00/) });
    await expect(run(admin, (tx) => eraseMember(tx, act(admin), teacher.membershipId, "request", NOW))).rejects.toMatchObject({ message: expect.stringMatching(/teacher of 1 class/) });
    const adminMembership = (await t.asOwner((db) => db.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, admin.userId))))[0]!.id;
    await expect(run(admin, (tx) => eraseMember(tx, act(admin), adminMembership, "x", NOW))).rejects.toMatchObject({ code: "CANNOT_ERASE_SELF" });
    const lender = await t.asOwner(async (db) => {
      const p = await makePerson(db, A.id, { number: "LOAN1", name: "Borrower" });
      const b = await makeBook(db, A.id);
      await db.insert(borrowRecords).values({ institutionId: A.id, userId: p.userId, bookId: b.id, dueDate: "2026-04-01", status: "BORROWED" });
      return p;
    });
    await expect(run(admin, (tx) => eraseMember(tx, act(admin), lender.membershipId, "request", NOW))).rejects.toMatchObject({ message: expect.stringMatching(/not been returned/) });
  });

  it("removes identifiers, access, links and enrolments but keeps the records", async () => {
    const kidX = await t.asOwner((db) => makePerson(db, A.id, { number: "GONE1", name: "Leaver" }));
    await t.asOwner((db) => db.update(memberships).set({ idDocumentPath: "/ids/leaver.jpg" }).where(eq(memberships.id, kidX.membershipId)));
    const mum = await t.asOwner((db) => makePerson(db, A.id, { number: "GONE2", name: "Leaver Mum" }));
    await run(admin, (tx) => enrol(tx, act(admin), { classId: cls, membershipId: kidX.membershipId }));
    await run(admin, (tx) => linkGuardian(tx, act(admin), { guardianMembershipId: mum.membershipId, studentMembershipId: kidX.membershipId, relationship: "MOTHER" }));
    await run(admin, (tx) => chargeMember(tx, act(admin), { membershipId: kidX.membershipId, title: "Fee", currency: "USD", amountCents: 500 }));
    await run(admin, (tx) => recordPayment(tx, act(admin), { membershipId: kidX.membershipId, currency: "USD", amountCents: 500, method: "CASH", receivedOn: "2026-03-10", today: TODAY }));

    const r = await run(admin, (tx) => eraseMember(tx, act(admin), kidX.membershipId, "Parent request", NOW));
    expect(r.idDocumentPath).toBe("/ids/leaver.jpg");
    const [m] = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.id, kidX.membershipId)));
    expect(m).toMatchObject({ status: "REJECTED", role: "MEMBER", idDocumentPath: null });
    expect(m!.memberNumber.startsWith(ERASED_PREFIX)).toBe(true);
    expect((await t.asOwner((db) => db.select().from(guardianLinks).where(eq(guardianLinks.studentMembershipId, kidX.membershipId))))[0]!.revokedAt).not.toBeNull();
    expect((await t.asOwner((db) => db.select().from(enrolments).where(eq(enrolments.membershipId, kidX.membershipId))))[0]!.status).toBe("WITHDRAWN");
    expect(await t.asOwner((db) => db.select().from(feePayments).where(eq(feePayments.membershipId, kidX.membershipId)))).toHaveLength(1);
    const log = await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "privacy.member_erased")));
    expect(log[0]!.metadata).toEqual({ reason: "Parent request" });
    await expect(run(admin, (tx) => eraseMember(tx, act(admin), kidX.membershipId, "again", NOW))).rejects.toMatchObject({ code: "ALREADY_ERASED" });
  });

  it("lets a person delete their own account across institutions, after checking every one first", async () => {
    const uid = (await t.asOwner(async (db) => {
      const p = await makePerson(db, A.id, { number: "SELF1", name: "Both Schools" });
      await db.insert(memberships).values({ userId: p.userId, institutionId: B.id, role: "MEMBER", status: "APPROVED", memberNumber: "SELFB" });
      return p;
    })).userId;
    // owes money at B: blocks the whole deletion, nothing changes anywhere
    const bm = (await t.asOwner((db) => db.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, uid)))).map((x) => x.id);
    const [mB] = await t.asOwner((db) => db.select({ id: memberships.id }).from(memberships).where(eq(memberships.institutionId, B.id)).then((rows) => rows.filter((r) => bm.includes(r.id))));
    await run(adminB, (tx) => chargeMember(tx, act(adminB), { membershipId: mB!.id, title: "Fee", currency: "USD", amountCents: 900 }));
    await expect(deleteOwnAccount(t.db, uid, NOW)).rejects.toMatchObject({ code: "DELETE_BLOCKED", message: expect.stringMatching(/owe USD 9\.00/) });
    expect((await t.asOwner((db) => db.select().from(users).where(eq(users.id, uid))))[0]!.fullName).toBe("Both Schools");

    await run(adminB, (tx) => recordPayment(tx, act(adminB), { membershipId: mB!.id, currency: "USD", amountCents: 900, method: "CASH", receivedOn: "2026-03-10", today: TODAY }));
    await deleteOwnAccount(t.db, uid, NOW);
    const [u] = await t.asOwner((db) => db.select().from(users).where(eq(users.id, uid)));
    expect(u).toMatchObject({ fullName: "Deleted user" });
    expect(u!.email).toBe(`deleted-${uid}@invalid.example`);
    expect(u!.password.startsWith("$2")).toBe(false);
    const ms = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.userId, uid)));
    expect(ms.every((m) => m.status === "REJECTED" && m.memberNumber.startsWith(ERASED_PREFIX))).toBe(true);
    await deleteOwnAccount(t.db, uid, NOW); // safe to run again
  });

  it("refuses the only administrator", async () => {
    await expect(deleteOwnAccount(t.db, adminB.userId, NOW)).rejects.toMatchObject({ code: "DELETE_BLOCKED", message: expect.stringMatching(/only administrator/) });
  });
});

describe("reports", () => {
  it("counts people by role, class fill and people not in a class", async () => {
    const p = await run(admin, (tx) => peopleOverview(tx, A.id));
    expect(p.byRole.ADMIN).toBe(1);
    expect(p.byRole.BURSAR).toBe(1);
    expect(p.byRole.TEACHER).toBe(1);
    expect(p.perClass[0]).toMatchObject({ name: "Form 1A", capacity: 30 });
    expect(p.perClass[0]!.n).toBeGreaterThanOrEqual(2);
    expect(p.pending).toBeGreaterThanOrEqual(1);
  });

  it("measures attendance over the window", async () => {
    const a = await run(admin, (tx) => attendanceOverview(tx, A.id, TODAY, 30));
    expect(a.total).toMatchObject({ PRESENT: 1, ABSENT: 1 });
    expect(a.rate).toBe(50);
    expect(a.byClass).toEqual([{ name: "Form 1A", counts: expect.anything(), rate: 50 }]);
    const none = await run(admin, (tx) => attendanceOverview(tx, A.id, "2026-09-01", 7));
    expect(none.rate).toBeNull();
  });

  it("reports money per currency, ignoring voided payments, with overdue and monthly receipts", async () => {
    const f = await run(bursar, (tx) => financeOverview(tx, A.id, TODAY));
    const usd = f.find((x) => x.currency === "USD")!;
    expect(usd).toMatchObject({ charged: 23500, paid: 18500, debtors: 1 });
    expect(usd.outstanding).toBe(5000);
    expect(usd.overdue).toBe(5000); // 100.00 was due 2026-02-01; only 50.00 of the balance is left, and the 30.00 trip is not due yet
    expect(usd.collectionRate).toBe(78.7); // earlier erasure test added one 5.00 charge, fully paid in March
    expect(usd.monthly.at(-1)).toEqual({ month: "2026-03-01", cents: 8500 });
    expect(usd.monthly.find((m) => m.month === "2026-02-01")!.cents).toBe(10000);
    expect(f.find((x) => x.currency === "ZWG")).toMatchObject({ charged: 500000, paid: 0, outstanding: 500000 });
  });

  it("never includes another institution", async () => {
    const f = await run(adminB, (tx) => financeOverview(tx, B.id, TODAY));
    expect(f.find((x) => x.currency === "USD")?.charged ?? 0).toBeLessThan(23500);
  });
});
