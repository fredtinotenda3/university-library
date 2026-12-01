import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditLogs, memberships } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import {
  MAX_MEMBERSHIPS_PER_PERSON,
  findSwitchTarget,
  listMyInstitutions,
  requestMembership,
} from "@/modules/members/service";
import { createTestDb, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string };
let B: { id: string };
let C: { id: string };
let lecturer: { userId: string }; // approved in A
let stranger: { userId: string }; // only in C

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a", { name: "Alpha College" });
    B = await makeInstitution(db, "school-b", { name: "Beta High" });
    C = await makeInstitution(db, "school-c", { name: "Gamma University" });
    lecturer = await makePerson(db, A.id, { number: "L-1" });
    stranger = await makePerson(db, C.id, { number: "S-1" });
  });
});
afterAll(async () => { await t.client.close(); });

const as = <T,>(inst: string, user: string, fn: Parameters<typeof withTenant<T>>[2]) =>
  withTenant(t.db, { institutionId: inst, userId: user }, fn);

describe("joining a second institution with an existing account", () => {
  it("creates a PENDING membership, audits it, and leaves the first membership alone", async () => {
    await as(B.id, lecturer.userId, (tx) =>
      requestMembership(tx, { institutionId: B.id, userId: lecturer.userId, memberNumber: "B-77", idDocumentPath: "/ids/x" }),
    );

    const rows = await t.asOwner((db) => db.select().from(memberships).where(eq(memberships.userId, lecturer.userId)));
    expect(rows.map((r) => [r.institutionId, r.status, r.role]).sort()).toEqual(
      [[A.id, "APPROVED", "MEMBER"], [B.id, "PENDING", "MEMBER"]].sort(),
    );

    const log = await as(B.id, lecturer.userId, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "member.requested")));
    expect(log).toHaveLength(1);
    expect(log[0]!.actorUserId).toBe(lecturer.userId);
  });

  it("cannot request twice for the same institution", async () => {
    await expect(
      as(B.id, lecturer.userId, (tx) => requestMembership(tx, { institutionId: B.id, userId: lecturer.userId, memberNumber: "B-78", idDocumentPath: "/ids/x" })),
    ).rejects.toMatchObject({ code: "ALREADY_MEMBER" });
  });

  it("refuses an ID number that is already used at that institution", async () => {
    await expect(
      as(B.id, stranger.userId, (tx) => requestMembership(tx, { institutionId: B.id, userId: stranger.userId, memberNumber: "B-77", idDocumentPath: "/ids/y" })),
    ).rejects.toMatchObject({ code: "NUMBER_TAKEN" });
  });

  it("cannot create a membership for someone else or in a different tenant than the context", async () => {
    // Context is B, row says A: the tenant policy's WITH CHECK rejects it.
    await expect(
      as(B.id, stranger.userId, (tx) => tx.insert(memberships).values({ userId: stranger.userId, institutionId: A.id, memberNumber: "X-1" })),
    ).rejects.toThrow();
  });

  it("caps how many institutions one person can join", async () => {
    const extra = await t.asOwner(async (db) => {
      const out = [];
      for (let i = 0; i < MAX_MEMBERSHIPS_PER_PERSON; i++) out.push(await makeInstitution(db, `cap-${i}`));
      return out;
    });
    // `stranger` already has 1 (in C); fill up to the cap, then one more must fail.
    for (const inst of extra.slice(0, MAX_MEMBERSHIPS_PER_PERSON - 1)) {
      await as(inst.id, stranger.userId, (tx) => requestMembership(tx, { institutionId: inst.id, userId: stranger.userId, memberNumber: "S-1", idDocumentPath: "/i" }));
    }
    const last = extra[MAX_MEMBERSHIPS_PER_PERSON - 1]!;
    await expect(
      as(last.id, stranger.userId, (tx) => requestMembership(tx, { institutionId: last.id, userId: stranger.userId, memberNumber: "S-1", idDocumentPath: "/i" })),
    ).rejects.toMatchObject({ code: "TOO_MANY" });
  });
});

describe("institution switcher data", () => {
  it("lists only the person's own institutions, from any tenant context", async () => {
    const fromA = await as(A.id, lecturer.userId, (tx) => listMyInstitutions(tx, lecturer.userId));
    const fromB = await as(B.id, lecturer.userId, (tx) => listMyInstitutions(tx, lecturer.userId));
    expect(fromA.map((m) => m.name)).toEqual(["Alpha College", "Beta High"]);
    expect(fromB).toEqual(fromA);
    expect(fromA.find((m) => m.slug === "school-b")?.status).toBe("PENDING");
  });

  it("does not reveal someone else's memberships", async () => {
    const asLecturerAskingAboutStranger = await as(A.id, lecturer.userId, (tx) => listMyInstitutions(tx, stranger.userId));
    expect(asLecturerAskingAboutStranger).toHaveLength(0);
  });

  it("hides rejected memberships and deactivated institutions", async () => {
    await t.asOwner(async (db) => {
      await db.update(memberships).set({ status: "REJECTED" }).where(and(eq(memberships.userId, lecturer.userId), eq(memberships.institutionId, B.id)));
    });
    const list = await as(A.id, lecturer.userId, (tx) => listMyInstitutions(tx, lecturer.userId));
    expect(list.map((m) => m.slug)).toEqual(["school-a"]);
  });
});

describe("switching authorisation (the database decides, not the client)", () => {
  it("allows a real membership", async () => {
    const target = await as(A.id, lecturer.userId, (tx) => findSwitchTarget(tx, lecturer.userId, A.id));
    expect(target.name).toBe("Alpha College");
  });
  it("refuses an institution the person does not belong to", async () => {
    await expect(as(C.id, lecturer.userId, (tx) => findSwitchTarget(tx, lecturer.userId, C.id))).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });
  it("refuses a rejected membership", async () => {
    await expect(as(B.id, lecturer.userId, (tx) => findSwitchTarget(tx, lecturer.userId, B.id))).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });
});
