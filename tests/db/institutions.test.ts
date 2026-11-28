import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { auditLogs, institutions } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import { DomainError } from "@/platform/errors";
import { createInstitution, getInstitutionSettings, updateInstitutionSettings } from "@/modules/institutions/service";
import { listAudit } from "@/modules/audit/queries";
import { institutionSettingsSchema, newInstitutionSchema } from "@/lib/validations";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string };
let B: { id: string };
let adminA: { userId: string };
let adminB: { userId: string };

const valid = { name: "School A, renamed", type: "COLLEGE", timezone: "Africa/Harare", loanDays: 14, maxActiveLoans: 3 } as const;

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a");
    B = await makeInstitution(db, "school-b");
    adminA = await makePerson(db, A.id, { role: "ADMIN" });
    adminB = await makePerson(db, B.id, { role: "ADMIN" });
  });
});
afterAll(async () => { await t.client.close(); });

const asA = <T,>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(t.db, { institutionId: A.id, userId: adminA.userId }, fn);

describe("institution settings", () => {
  it("updates the caller's own institution and audits only what changed", async () => {
    const res = await asA((tx) => updateInstitutionSettings(tx, { institutionId: A.id, actorUserId: adminA.userId, values: valid }));
    expect(res.changed.sort()).toEqual(["loanDays", "maxActiveLoans", "name", "type"]);

    const s = await asA((tx) => getInstitutionSettings(tx, A.id));
    expect(s).toMatchObject({ name: "School A, renamed", type: "COLLEGE", loanDays: 14, maxActiveLoans: 3, slug: "school-a" });

    const log = await asA((tx) => tx.select().from(auditLogs).where(eq(auditLogs.action, "institution.updated")));
    expect(log).toHaveLength(1);
    expect(log[0]!.actorUserId).toBe(adminA.userId);
    expect(Object.keys((log[0]!.metadata as { changes: object }).changes).sort()).toEqual(["loanDays", "maxActiveLoans", "name", "type"]);
  });

  it("is a no-op, with no audit row, when nothing changed", async () => {
    const before = await asA((tx) => tx.select().from(auditLogs));
    const res = await asA((tx) => updateInstitutionSettings(tx, { institutionId: A.id, actorUserId: adminA.userId, values: valid }));
    expect(res.changed).toEqual([]);
    const after = await asA((tx) => tx.select().from(auditLogs));
    expect(after).toHaveLength(before.length);
  });

  it("cannot touch another institution (row level security)", async () => {
    // Row filter hides B's row, so the service cannot even find it.
    await expect(
      asA((tx) => updateInstitutionSettings(tx, { institutionId: B.id, actorUserId: adminA.userId, values: { ...valid, name: "Hijacked" } })),
    ).rejects.toThrow(/not found/i);
    // And a raw UPDATE aimed at B changes nothing.
    const rows = await asA((tx) => tx.update(institutions).set({ name: "Hijacked" }).where(eq(institutions.id, B.id)).returning({ id: institutions.id }));
    expect(rows).toHaveLength(0);
    const b = await t.asOwner((db) => db.select().from(institutions).where(eq(institutions.id, B.id)));
    expect(b[0]!.name).toBe("SCHOOL-B");
  });

  it("cannot change the slug or deactivate the tenant (column privileges)", async () => {
    await expectDbError(asA((tx) => tx.execute(sql`update institutions set slug = 'taken-over'`)), /permission denied/i);
    await expectDbError(asA((tx) => tx.execute(sql`update institutions set is_active = false`)), /permission denied/i);
  });

  it("cannot create or delete institutions", async () => {
    await expectDbError(asA((tx) => tx.execute(sql`insert into institutions (slug, name) values ('rogue', 'Rogue')`)), /permission denied/i);
    await expectDbError(asA((tx) => tx.execute(sql`delete from institutions`)), /permission denied/i);
  });

  it("still lets sign-up look an institution up by slug before any tenant context exists", async () => {
    const rows = await t.db.select({ slug: institutions.slug }).from(institutions).where(eq(institutions.slug, "school-b"));
    expect(rows).toHaveLength(1);
  });

  it("database checks hold even if validation is bypassed", async () => {
    await expectDbError(asA((tx) => tx.execute(sql`update institutions set loan_days = 0`)), /institutions_loan_days_range|check/i);
  });
});

describe("operator: create institution", () => {
  it("creates a tenant and refuses a duplicate slug with a clear error", async () => {
    const input = newInstitutionSchema.parse({ ...valid, slug: " Harare-High ", name: "Harare High" });
    expect(input.slug).toBe("harare-high");
    const row = await t.asOwner((db) => createInstitution(db, input));
    expect(row.slug).toBe("harare-high");
    await expect(t.asOwner((db) => createInstitution(db, input))).rejects.toMatchObject({ code: "SLUG_TAKEN" } satisfies Partial<DomainError>);
  });
});

describe("settings validation", () => {
  const base = { name: "X School", type: "HIGH_SCHOOL", timezone: "Africa/Harare", loanDays: "7", maxActiveLoans: "5" };
  it("accepts form strings and coerces numbers", () => {
    expect(institutionSettingsSchema.parse(base)).toMatchObject({ loanDays: 7, maxActiveLoans: 5 });
  });
  it.each([
    ["bad time zone", { timezone: "Mars/Olympus" }],
    ["zero loan days", { loanDays: "0" }],
    ["too many loans", { maxActiveLoans: "51" }],
    ["fractional days", { loanDays: "2.5" }],
    ["unknown type", { type: "ACADEMY" }],
    ["short name", { name: "X" }],
  ])("rejects %s", (_n, patch) => {
    expect(institutionSettingsSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
  it.each(["-bad", "bad-", "Has Space", "a", "UPPER_case", "x".repeat(64)])("rejects slug %j", (slug) => {
    expect(newInstitutionSchema.safeParse({ ...base, slug }).success).toBe(false);
  });
});

describe("activity log", () => {
  it("lists only the tenant's own entries, newest first, with search and paging", async () => {
    await withTenant(t.db, { institutionId: B.id, userId: adminB.userId }, (tx) =>
      recordAudit(tx, { institutionId: B.id, actorUserId: adminB.userId, action: "book.created", entityType: "book" }),
    );
    for (let i = 0; i < 3; i++) {
      await asA((tx) => recordAudit(tx, { institutionId: A.id, actorUserId: adminA.userId, action: "book.created", entityType: "book", metadata: { i } }));
    }
    const all = await asA((tx) => listAudit(tx, { pageSize: 2 }));
    expect(all.total).toBe(4); // 1 settings change + 3 books, none of B's
    expect(all.items).toHaveLength(2);
    expect(all.pageCount).toBe(2);
    expect(all.items[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(all.items[1]!.createdAt.getTime());

    const filtered = await asA((tx) => listAudit(tx, { q: "institution" }));
    expect(filtered.items.map((e) => e.action)).toEqual(["institution.updated"]);

    // LIKE wildcards in the search box are literals, not patterns.
    const wild = await asA((tx) => listAudit(tx, { q: "%" }));
    expect(wild.total).toBe(0);
  });
});
