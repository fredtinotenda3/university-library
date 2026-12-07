import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditLogs, feeReminders, users } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createAcademicYear, createClass, enrol } from "@/modules/academics/service";
import { chargeMember, recordPayment, voidCharge } from "@/modules/fees/service";
import { claimReminders, mailable, planReminders, REMINDER_COOLDOWN_DAYS } from "@/modules/fees/reminders";
import { noticeRecipients } from "@/modules/announcements/recipients";
import { linkGuardian } from "@/modules/guardians/service";
import { feeReminderEmail, noticeEmail } from "@/platform/notifications/templates";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
type W = { institutionId: string; userId: string };
let admin: W;
let owes: { userId: string; membershipId: string }, late: { userId: string; membershipId: string }, paidUp: { userId: string; membershipId: string };
let mum: { userId: string; membershipId: string }, gone: { userId: string; membershipId: string }, teacher: { userId: string; membershipId: string };
let cls = "";
const TODAY = "2026-03-18";
const NOW = new Date("2026-03-18T10:00:00Z");
const run = <T,>(w: W, fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, w, fn);
const act = (w: W) => ({ institutionId: w.institutionId, actorUserId: w.userId });
const emailOf = async (id: string) => (await t.asOwner((db) => db.select({ e: users.email }).from(users).where(eq(users.id, id))))[0]!.e;

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "m14-a");
    B = await makeInstitution(db, "m14-b");
    admin = { institutionId: A.id, userId: (await makePerson(db, A.id, { role: "ADMIN", number: "AD1", name: "Admin" })).userId };
    owes = await makePerson(db, A.id, { number: "S001", name: "Owes Not Late" });
    late = await makePerson(db, A.id, { number: "S002", name: "Late Payer" });
    paidUp = await makePerson(db, A.id, { number: "S003", name: "Paid Up" });
    mum = await makePerson(db, A.id, { number: "P001", name: "Late Mum" });
    gone = await makePerson(db, A.id, { number: "S004", name: "Deleted Person" });
    teacher = await makePerson(db, A.id, { role: "TEACHER", number: "T01", name: "Teacher" });
    await makePerson(db, B.id, { number: "BB1", name: "Other School" });
  });
  const a = act(admin);
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: owes.membershipId, title: "Trip", currency: "USD", amountCents: 3000, dueDate: "2026-09-01" }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: late.membershipId, title: "Tuition", currency: "USD", amountCents: 10000, dueDate: "2026-02-01" }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: late.membershipId, title: "Uniform", currency: "ZWG", amountCents: 20000 }));
  await run(admin, (tx) => recordPayment(tx, a, { membershipId: late.membershipId, currency: "USD", amountCents: 4000, method: "CASH", receivedOn: "2026-03-01", today: TODAY }));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: paidUp.membershipId, title: "Tuition", currency: "USD", amountCents: 5000, dueDate: "2026-02-01" }));
  await run(admin, (tx) => recordPayment(tx, a, { membershipId: paidUp.membershipId, currency: "USD", amountCents: 5000, method: "CASH", receivedOn: "2026-03-01", today: TODAY }));
  const voided = await run(admin, (tx) => chargeMember(tx, a, { membershipId: paidUp.membershipId, title: "Mistake", currency: "USD", amountCents: 999 }));
  await run(admin, (tx) => voidCharge(tx, a, voided.id, "Entered in error"));
  await run(admin, (tx) => chargeMember(tx, a, { membershipId: gone.membershipId, title: "Fee", currency: "USD", amountCents: 100 }));
  await t.asOwner((db) => db.update(users).set({ email: `deleted-${gone.userId}@invalid.example` }).where(eq(users.id, gone.userId)));
  await run(admin, (tx) => linkGuardian(tx, a, { guardianMembershipId: mum.membershipId, studentMembershipId: late.membershipId, relationship: "MOTHER" }));
  const y = await run(admin, (tx) => createAcademicYear(tx, a, { name: "2026", startDate: "2026-01-01", endDate: "2026-12-31", isCurrent: true }));
  cls = (await run(admin, (tx) => createClass(tx, a, { name: "Form 1A", academicYearId: y.id, teacherMembershipId: teacher.membershipId }))).id;
  await run(admin, (tx) => enrol(tx, a, { classId: cls, membershipId: late.membershipId }));
});
afterAll(async () => { await t.client.close(); });

describe("reminder planning", () => {
  it("picks people who owe, per currency, ignoring voided money and settled people", async () => {
    const p = await run(admin, (tx) => planReminders(tx, A.id, TODAY, NOW, { overdueOnly: false }));
    expect(p.people.map((x) => x.name)).toEqual(["Late Payer", "Owes Not Late"]);
    expect(p.people[0]!.lines).toEqual([
      { currency: "USD", balance: 6000, overdue: 6000 },
      { currency: "ZWG", balance: 20000, overdue: 0 },
    ]);
    expect(p.unreachable).toBe(1); // the deleted account has nobody to tell
  });

  it("includes the linked parent, and only overdue lines when asked", async () => {
    const p = await run(admin, (tx) => planReminders(tx, A.id, TODAY, NOW, { overdueOnly: true }));
    expect(p.people.map((x) => x.name)).toEqual(["Late Payer"]);
    expect(p.people[0]!.lines).toEqual([{ currency: "USD", balance: 6000, overdue: 6000 }]);
    expect(p.people[0]!.recipients.map((r) => [r.email, r.isParent])).toEqual([[(await emailOf(late.userId)).toLowerCase(), false], [(await emailOf(mum.userId)).toLowerCase(), true]]);
  });

  it("never mails a deleted account's placeholder address", () => {
    expect(mailable("deleted-x@invalid.example")).toBe(false);
    expect(mailable("a@b.co")).toBe(true);
  });
});

describe("reminder claim and cool-down", () => {
  it("records who was reminded, audits it, and refuses to repeat within the cool-down", async () => {
    const first = await run(admin, (tx) => claimReminders(tx, act(admin), TODAY, NOW, { overdueOnly: false }));
    expect(first.people).toHaveLength(2);
    const rows = await run(admin, (tx) => tx.select().from(feeReminders));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.membershipId === late.membershipId)).toMatchObject({ recipients: 2, owed: { USD: 6000, ZWG: 20000 } });
    expect((await run(admin, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "fees.reminders_sent"))))).toHaveLength(1);

    const again = await run(admin, (tx) => claimReminders(tx, act(admin), TODAY, new Date(NOW.getTime() + 60_000), { overdueOnly: false }));
    expect(again.people).toHaveLength(0);
    expect(again.recentlyReminded).toBe(2);
    expect(await run(admin, (tx) => tx.select().from(feeReminders))).toHaveLength(2);
  });

  it("reminds again after the cool-down", async () => {
    const later = new Date(NOW.getTime() + (REMINDER_COOLDOWN_DAYS * 24 * 60 * 60 + 60) * 1000);
    const p = await run(admin, (tx) => claimReminders(tx, act(admin), "2026-03-26", later, { overdueOnly: false }));
    expect(p.people).toHaveLength(2);
  });

  it("is isolated per institution and append-only for the app role", async () => {
    expect(await run({ institutionId: B.id, userId: admin.userId }, (tx) => tx.select().from(feeReminders))).toEqual([]);
    await expectDbError(t.db.update(feeReminders).set({ recipients: 3 }), /permission denied/i);
    await expectDbError(t.db.delete(feeReminders), /permission denied/i);
  });
});

describe("notice recipients", () => {
  it("everyone approved for an institution-wide notice, never the author or deleted accounts", async () => {
    const r = await run(admin, (tx) => noticeRecipients(tx, A.id, null, admin.userId));
    const emails = r.recipients.map((x) => x.email);
    expect(emails).not.toContain((await emailOf(admin.userId)).toLowerCase());
    expect(emails.some((e) => e.endsWith("@invalid.example"))).toBe(false);
    expect(emails).toContain((await emailOf(owes.userId)).toLowerCase());
    expect(r.truncated).toBe(false);
  });

  it("a class notice goes to its students, their parents and its teacher, and nobody else", async () => {
    const r = await run(admin, (tx) => noticeRecipients(tx, A.id, cls, admin.userId));
    expect(r.recipients.map((x) => x.fullName).sort()).toEqual(["Late Mum", "Late Payer", "Teacher"]);
    const fromTeacher = await run(admin, (tx) => noticeRecipients(tx, A.id, cls, teacher.userId));
    expect(fromTeacher.recipients.map((x) => x.fullName).sort()).toEqual(["Late Mum", "Late Payer"]);
  });
});

describe("e-mail templates", () => {
  it("escape everything a person typed", () => {
    const n = noticeEmail("School <b>", "<script>x</script>", "a & <i>b</i>", "For everyone", "https://x.test/announcements");
    expect(n.html).not.toMatch(/<script>|<i>b<\/i>/);
    expect(n.html).toContain("&lt;i&gt;b&lt;/i&gt;");
    const f = feeReminderEmail("School", "Kid <x>", [{ currency: "USD", amount: "USD 60.00", overdue: "USD 60.00" }], "https://x.test/family", true);
    expect(f.html).not.toContain("<x>");
    expect(f.html).toContain("past its due date");
    expect(f.subject).toContain("for Kid <x>"); // subjects are plain text, not HTML
  });
});
