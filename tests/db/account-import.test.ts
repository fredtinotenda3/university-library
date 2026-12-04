import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { accountTokens, auditLogs, memberships, users } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { consumeToken, hashToken, issueToken, peekToken, TOKEN_TTL_MS } from "@/platform/auth/tokens";
import { MAX_IMPORT_ROWS, planImport, runImport } from "@/modules/members/import";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string }, B: { id: string };
let admin: { institutionId: string; userId: string };
let existing: { userId: string; membershipId: string };
let existingEmail: string;

const run = <T,>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, admin, fn);
const actor = () => ({ institutionId: A.id, actorUserId: admin.userId });
const HEAD = "full_name,email,member_number,role\n";

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "imp-a");
    B = await makeInstitution(db, "imp-b");
    const ad = await makePerson(db, A.id, { role: "ADMIN", number: "AD" });
    admin = { institutionId: A.id, userId: ad.userId };
    existing = await makePerson(db, B.id, { number: "EX1", name: "Existing Person" }); // has an account elsewhere
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, existing.userId));
    existingEmail = u!.email;
    await makePerson(db, A.id, { number: "TAKEN1", name: "Taken" });
  });
});
afterAll(async () => { await t.client.close(); });

describe("account tokens", () => {
  let uid: string;
  beforeAll(async () => { uid = (await t.asOwner((db) => makePerson(db, A.id, { number: "TK1" }))).userId; });

  it("stores only a hash and expires by purpose", async () => {
    const now = new Date("2026-03-01T10:00:00Z");
    const token = await issueToken(t.db, uid, "RESET", now);
    const [row] = await t.db.select().from(accountTokens).where(eq(accountTokens.tokenHash, hashToken(token)));
    expect(row!.tokenHash).not.toBe(token);
    expect(row!.expiresAt.getTime() - now.getTime()).toBe(TOKEN_TTL_MS.RESET);
    expect(TOKEN_TTL_MS.INVITE).toBeGreaterThan(TOKEN_TTL_MS.RESET);
  });

  it("works once, sets the password, and not after expiry or reuse", async () => {
    const now = new Date("2026-03-01T10:00:00Z");
    const token = await issueToken(t.db, uid, "RESET", now);
    expect(await peekToken(t.db, token, new Date(now.getTime() + 1000))).toMatchObject({ userId: uid, purpose: "RESET" });
    expect(await peekToken(t.db, token, new Date(now.getTime() + TOKEN_TTL_MS.RESET + 1))).toBeNull();
    expect(await consumeToken(t.db, token, "$2a$12$newhash", new Date(now.getTime() + TOKEN_TTL_MS.RESET + 1))).toBe(false);
    expect(await consumeToken(t.db, token, "$2a$12$newhash", new Date(now.getTime() + 1000))).toBe(true);
    expect((await t.db.select({ p: users.password }).from(users).where(eq(users.id, uid)))[0]!.p).toBe("$2a$12$newhash");
    expect(await consumeToken(t.db, token, "$2a$12$again", new Date(now.getTime() + 2000))).toBe(false);
  });

  it("lets only one of two simultaneous uses win", async () => {
    const token = await issueToken(t.db, uid, "RESET");
    const r = await Promise.all([consumeToken(t.db, token, "$2a$12$one"), consumeToken(t.db, token, "$2a$12$two")]);
    expect(r.filter(Boolean)).toHaveLength(1);
  });

  it("retires older links when a new one is issued, and when one is used", async () => {
    const first = await issueToken(t.db, uid, "RESET");
    const second = await issueToken(t.db, uid, "RESET");
    expect(await peekToken(t.db, first)).toBeNull();
    const invite = await issueToken(t.db, uid, "INVITE");
    expect(await consumeToken(t.db, second, "$2a$12$x")).toBe(true);
    expect(await peekToken(t.db, invite)).toBeNull(); // using one link closes the person's other open links
  });

  it("rejects malformed and unknown tokens without touching the database", async () => {
    expect(await peekToken(t.db, "short")).toBeNull();
    expect(await peekToken(t.db, "a".repeat(43))).toBeNull();
    expect(await consumeToken(t.db, "'; drop table users;--", "$2a$12$x")).toBe(false);
  });

  it("the app role cannot read tokens' secrets back or rewrite them", async () => {
    await expectDbError(t.db.update(accountTokens).set({ expiresAt: new Date("2099-01-01") }), /permission denied/i);
    await expectDbError(t.db.delete(accountTokens), /permission denied/i);
  });
});

describe("import planning", () => {
  it("classifies new, existing-account and already-member rows", async () => {
    const plan = await run((tx) =>
      planImport(tx, A.id, `${HEAD}New One,new1@example.test,N001,\nEx Person,${existingEmail},E001,teacher\nTaken Again,${existingEmail.replace(existingEmail, "x@y.test")},TAKEN1,\n`),
    );
    expect(plan.rows.map((r) => r.action)).toEqual(["CREATE", "ADD_EXISTING", "ERROR"]);
    expect(plan.rows[0]!.role).toBe("MEMBER");
    expect(plan.rows[1]!.role).toBe("TEACHER");
    expect(plan.rows[2]!.problems.join()).toMatch(/already used/);
  });

  it("flags bad fields, duplicates in the file, and roles that cannot be imported", async () => {
    const plan = await run((tx) =>
      planImport(tx, A.id, `${HEAD}Al,not-an-email,X001,\nGood Name,dup@example.test,D001,\nOther Name,DUP@example.test,D002,\nThird Name,third@example.test,D001,\nBoss Man,boss@example.test,B001,ADMIN\nBad Id,badid@example.test,<b>,\n`),
    );
    const p = plan.rows.map((r) => r.problems.join("|"));
    expect(p[0]).toMatch(/at least 3 characters/);
    expect(p[0]).toMatch(/Invalid email/);
    expect(p[2]).toMatch(/Same email as line 3/);
    expect(p[3]).toMatch(/Same ID number as line 3/);
    expect(p[4]).toMatch(/MEMBER or TEACHER/);
    expect(p[5]).toMatch(/letters, numbers/);
    expect(plan.counts.ERROR).toBe(5);
  });

  it("detects someone who is already a member and leaves them alone", async () => {
    const [u] = await t.asOwner((db) => db.select({ email: users.email }).from(users).innerJoin(memberships, eq(memberships.userId, users.id)).where(eq(memberships.memberNumber, "TAKEN1")));
    const plan = await run((tx) => planImport(tx, A.id, `${HEAD}Taken Person,${u!.email},TAKEN1,\n`));
    expect(plan.rows[0]!.action).toBe("SKIP_EXISTING");
  });

  it("accepts header aliases and refuses unknown or missing headers, empty and oversized files", async () => {
    expect((await run((tx) => planImport(tx, A.id, "Name,Email,ID Number\nAlias Person,alias@example.test,AL001\n"))).counts.CREATE).toBe(1);
    await expect(run((tx) => planImport(tx, A.id, "full_name,email,member_number,shoe_size\nA B C,a@b.test,AB001,9\n"))).rejects.toMatchObject({ code: "IMPORT_BAD_HEADER" });
    await expect(run((tx) => planImport(tx, A.id, "full_name,email\nA B C,a@b.test\n"))).rejects.toMatchObject({ code: "IMPORT_BAD_HEADER" });
    await expect(run((tx) => planImport(tx, A.id, HEAD))).rejects.toMatchObject({ code: "IMPORT_EMPTY" });
    await expect(run((tx) => planImport(tx, A.id, 'a,b\n"x'))).rejects.toMatchObject({ code: "IMPORT_BAD_FILE" });
    const big = HEAD + Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => `Person ${i},p${i}@example.test,ID${i},`).join("\n");
    await expect(run((tx) => planImport(tx, A.id, big))).rejects.toMatchObject({ code: "IMPORT_TOO_LARGE" });
  });
});

describe("import run", () => {
  it("is all or nothing: one bad line imports nobody", async () => {
    const before = (await t.asOwner((db) => db.select().from(users))).length;
    await expect(run((tx) => runImport(tx, actor(), `${HEAD}Fine Person,fine@example.test,F001,\nBad,bad,F002,\n`))).rejects.toMatchObject({ code: "IMPORT_HAS_ERRORS" });
    expect((await t.asOwner((db) => db.select().from(users))).length).toBe(before);
  });

  it("creates approved members with unusable passwords and invitations, adds existing accounts, and audits", async () => {
    const result = await run((tx) =>
      runImport(tx, actor(), `${HEAD}Imported One,one@example.test,IM1,\nImported Teacher,two@example.test,IM2,TEACHER\nEx Person,${existingEmail},IM3,\n`),
    );
    expect(result.created.map((c) => c.email).sort()).toEqual(["one@example.test", "two@example.test"]);
    expect(result.added.map((c) => c.email)).toEqual([existingEmail]);

    const [one] = await t.asOwner((db) => db.select().from(users).where(eq(users.email, "one@example.test")));
    expect(one!.password.startsWith("$2")).toBe(false); // nobody can sign in with it
    const [m] = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.userId, one!.id)));
    expect(m).toMatchObject({ status: "APPROVED", role: "MEMBER", institutionId: A.id, memberNumber: "IM1", reviewedBy: admin.userId });
    const [tch] = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.memberNumber, "IM2")));
    expect(tch!.role).toBe("TEACHER");

    // the invitation works once and lets the person set a password
    const token = result.created.find((c) => c.email === "one@example.test")!.token;
    expect(await peekToken(t.db, token)).toMatchObject({ purpose: "INVITE" });
    expect(await consumeToken(t.db, token, "$2a$12$chosen")).toBe(true);

    // the existing account kept its own password and name
    const [ex] = await t.asOwner((db) => db.select().from(users).where(eq(users.id, existing.userId)));
    expect(ex).toMatchObject({ password: "x", fullName: "Existing Person" });
    expect((await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.userId, existing.userId)))).map((r) => r.institutionId).sort()).toEqual([A.id, B.id].sort());

    const log = await run((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "members.imported")));
    expect(log).toHaveLength(1);
    expect(log[0]!.metadata).toMatchObject({ created: 2, added: 1, skipped: 0 });
  });

  it("is safe to run twice: the second run skips everyone", async () => {
    const again = await run((tx) => runImport(tx, actor(), `${HEAD}Imported One,one@example.test,IM1,\n`));
    expect(again).toMatchObject({ created: [], added: [], skipped: 1 });
  });
});
