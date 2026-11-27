import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { books, borrowRecords, auditLogs } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import {
  borrowBook,
  returnBook,
  updateBook,
  listBooks,
  listUserLoans,
  dashboardStats,
} from "@/modules/library/service";
import { changeRole, reviewMembership } from "@/modules/members/service";
import { createTestDb, type TestDb } from "../helpers/db";
import { makeBook, makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let inst: { id: string };

beforeAll(async () => {
  t = await createTestDb();
  inst = await t.asOwner((db) =>
    makeInstitution(db, "uni", { maxActiveLoans: 2, loanDays: 7 }),
  );
});
afterAll(async () => {
  await t.client.close();
});

const scope = (userId?: string) => ({ institutionId: inst.id, userId });
const borrow = (userId: string, bookId: string, now?: Date) =>
  withTenant(t.db, scope(userId), (tx) =>
    borrowBook(tx, { institutionId: inst.id, userId, bookId, now }),
  );

describe("borrowing", () => {
  it("decrements stock and sets the due date from the institution's loan period", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const book = await t.asOwner((db) => makeBook(db, inst.id, { totalCopies: 3 }));

    const now = new Date("2030-03-01T10:00:00Z");
    const res = await borrow(userId, book.id, now);
    expect(res.dueDate).toBe("2030-03-08");

    const [row] = await withTenant(t.db, scope(), (tx) =>
      tx.select().from(books).where(eq(books.id, book.id)),
    );
    expect(row.availableCopies).toBe(2);
  });

  it("never lends the last copy twice (back-to-back requests)", async () => {
    const [a, b] = await t.asOwner(async (db) => [
      await makePerson(db, inst.id),
      await makePerson(db, inst.id),
    ]);
    const book = await t.asOwner((db) => makeBook(db, inst.id, { totalCopies: 1 }));

    const results = await Promise.allSettled([
      borrow(a.userId, book.id),
      borrow(b.userId, book.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "UNAVAILABLE" });

    const [row] = await withTenant(t.db, scope(), (tx) =>
      tx.select().from(books).where(eq(books.id, book.id)),
    );
    expect(row.availableCopies).toBe(0);
  });

  it("rejects a second active loan of the same title without consuming a copy", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const book = await t.asOwner((db) => makeBook(db, inst.id, { totalCopies: 5 }));
    await borrow(userId, book.id);
    await expect(borrow(userId, book.id)).rejects.toMatchObject({ code: "ALREADY_BORROWED" });

    const [row] = await withTenant(t.db, scope(), (tx) =>
      tx.select().from(books).where(eq(books.id, book.id)),
    );
    expect(row.availableCopies).toBe(4); // rollback restored the decrement
  });

  it("enforces the per-institution loan limit", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const [b1, b2, b3] = await t.asOwner(async (db) => [
      await makeBook(db, inst.id, { totalCopies: 2 }),
      await makeBook(db, inst.id, { totalCopies: 2 }),
      await makeBook(db, inst.id, { totalCopies: 2 }),
    ]);
    await borrow(userId, b1.id);
    await borrow(userId, b2.id);
    await expect(borrow(userId, b3.id)).rejects.toMatchObject({ code: "LOAN_LIMIT" });
  });

  it("blocks members who are not approved", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id, { status: "PENDING" }));
    const book = await t.asOwner((db) => makeBook(db, inst.id));
    await expect(borrow(userId, book.id)).rejects.toMatchObject({ code: "NOT_APPROVED" });
  });

  it("blocks borrowing while a loan is overdue", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const [old, fresh] = await t.asOwner(async (db) => [
      await makeBook(db, inst.id, { totalCopies: 2 }),
      await makeBook(db, inst.id, { totalCopies: 2 }),
    ]);
    await borrow(userId, old.id, new Date("2020-01-01T08:00:00Z")); // due 2020-01-08
    await expect(borrow(userId, fresh.id)).rejects.toMatchObject({ code: "HAS_OVERDUE" });
  });

  it("reports unknown books as not found", async () => {
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    await expect(
      borrow(userId, "11111111-1111-4111-8111-111111111111"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("returning", () => {
  it("restores stock once and refuses a double return", async () => {
    const lib = await t.asOwner((db) => makePerson(db, inst.id, { role: "LIBRARIAN" }));
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const book = await t.asOwner((db) => makeBook(db, inst.id, { totalCopies: 1 }));
    const { recordId } = await borrow(userId, book.id);

    const ret = () =>
      withTenant(t.db, scope(lib.userId), (tx) =>
        returnBook(tx, {
          institutionId: inst.id,
          recordId,
          actorUserId: lib.userId,
          timezone: "Africa/Harare",
        }),
      );
    await ret();
    await expect(ret()).rejects.toMatchObject({ code: "NOT_ACTIVE" });

    const [row] = await withTenant(t.db, scope(), (tx) =>
      tx.select().from(books).where(eq(books.id, book.id)),
    );
    expect(row.availableCopies).toBe(1);

    const loans = await withTenant(t.db, scope(userId), (tx) =>
      listUserLoans(tx, userId, "Africa/Harare"),
    );
    expect(loans.active).toHaveLength(0);
    expect(loans.history.map((l) => l.id)).toContain(recordId);

    const audit = await withTenant(t.db, scope(), (tx) =>
      tx.select().from(auditLogs).where(eq(auditLogs.entityId, recordId)),
    );
    expect(audit.map((a) => a.action).sort()).toEqual(["loan.created", "loan.returned"]);
  });
});

describe("catalogue administration", () => {
  it("keeps on-loan copies consistent when total copies change", async () => {
    const admin = await t.asOwner((db) => makePerson(db, inst.id, { role: "ADMIN" }));
    const { userId } = await t.asOwner((db) => makePerson(db, inst.id));
    const book = await t.asOwner((db) => makeBook(db, inst.id, { totalCopies: 4 }));
    await borrow(userId, book.id);
    await borrow((await t.asOwner((db) => makePerson(db, inst.id))).userId, book.id);

    const input = {
      title: book.title, author: book.author, genre: book.genre, rating: 5,
      coverUrl: book.coverUrl, coverColor: book.coverColor, description: book.description,
      videoUrl: book.videoUrl, summary: book.summary,
    };
    const update = (totalCopies: number) =>
      withTenant(t.db, scope(admin.userId), (tx) =>
        updateBook(tx, {
          institutionId: inst.id, actorUserId: admin.userId, bookId: book.id,
          input: { ...input, totalCopies },
        }),
      );

    await expect(update(1)).rejects.toMatchObject({ code: "COPIES_BELOW_LOANED" });
    const grown = await update(10);
    expect(grown.availableCopies).toBe(8); // 10 total - 2 on loan
  });

  it("escapes LIKE wildcards in catalogue search", async () => {
    await t.asOwner((db) => makeBook(db, inst.id, { title: "100% Pure Maths" }));
    const hit = await withTenant(t.db, scope(), (tx) => listBooks(tx, { q: "100%" }));
    expect(hit.items.map((b) => b.title)).toContain("100% Pure Maths");
    const none = await withTenant(t.db, scope(), (tx) => listBooks(tx, { q: "%" }));
    expect(none.items.every((b) => b.title.includes("%"))).toBe(true);
  });

  it("computes dashboard figures", async () => {
    const s = await withTenant(t.db, scope(), (tx) => dashboardStats(tx, "Africa/Harare"));
    expect(s.titles).toBeGreaterThan(0);
    expect(s.activeLoans).toBeGreaterThan(0);
    expect(s.overdueLoans).toBeGreaterThanOrEqual(1);
  });
});

describe("member administration", () => {
  it("approves a pending request exactly once", async () => {
    const admin = await t.asOwner((db) => makePerson(db, inst.id, { role: "ADMIN" }));
    const p = await t.asOwner((db) => makePerson(db, inst.id, { status: "PENDING" }));
    const review = () =>
      withTenant(t.db, scope(admin.userId), (tx) =>
        reviewMembership(tx, {
          institutionId: inst.id, actorUserId: admin.userId,
          membershipId: p.membershipId, decision: "APPROVED",
        }),
      );
    await review();
    await expect(review()).rejects.toMatchObject({ code: "NOT_PENDING" });
  });

  it("refuses to demote the last administrator", async () => {
    const solo = await t.asOwner(async (db) => {
      const i = await makeInstitution(db, "solo");
      const a = await makePerson(db, i.id, { role: "ADMIN" });
      return { i, a };
    });
    await expect(
      withTenant(t.db, { institutionId: solo.i.id, userId: solo.a.userId }, (tx) =>
        changeRole(tx, {
          institutionId: solo.i.id, actorUserId: solo.a.userId,
          membershipId: solo.a.membershipId, role: "MEMBER",
        }),
      ),
    ).rejects.toMatchObject({ code: "LAST_ADMIN" });
  });
});

void borrowRecords;
