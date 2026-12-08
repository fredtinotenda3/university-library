import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { attendanceRecords, borrowRecords, feePayments, institutions, marks, users } from "@/database/schema";
import { seedDemo } from "../../scripts/lib/demo-seed";
import { createTestDb } from "../helpers/db";

describe("demo school seed", () => {
  it("builds a complete school, with its own institution, and refuses to run twice", async () => {
    const t = await createTestDb();
    const logs: string[] = [];
    const result = await t.asOwner((db) =>
      seedDemo(db, { slug: "greenfield-demo", hashPassword: async (p) => `hashed:${p}`, log: (m) => logs.push(m), now: new Date("2026-11-20T09:00:00Z") }),
    );
    expect(result.credentials.length).toBe(9);
    expect(new Set(result.credentials.map((c) => c.password)).size).toBe(9);
    expect(result.credentials.every((c) => c.email.endsWith("@greenfield-demo.test"))).toBe(true);
    expect(result.credentials.map((c) => c.role)).toEqual(expect.arrayContaining(["ADMIN", "BURSAR", "LIBRARIAN", "TEACHER", "MEMBER"]));

    await t.asOwner(async (db) => {
      const count = async (table: Parameters<ReturnType<typeof db.select>["from"]>[0]) => Number((await db.select({ n: sql<number>`count(*)` }).from(table))[0]!.n);
      expect(await count(users)).toBe(3 + 6 + 48 + 12);
      expect(await count(attendanceRecords)).toBe(6 * 16 * 20);
      expect(await count(marks)).toBeGreaterThan(250);
      expect(await count(feePayments)).toBeGreaterThan(60);
      const loans = await db.select().from(borrowRecords);
      expect(loans.length).toBe(35);
      expect(loans.filter((l) => !l.returnDate).length).toBe(9);
      expect((await db.select().from(institutions).where(eq(institutions.slug, "greenfield-demo"))).length).toBe(1);
    });

    await expect(
      t.asOwner((db) => seedDemo(db, { slug: "greenfield-demo", hashPassword: async (p) => p })),
    ).rejects.toThrow();
  }, 120_000);
});
