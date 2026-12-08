import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { books, borrowRecords, memberships } from "@/database/schema";
import { withTenant } from "@/platform/db/tenant";
import { createTestDb, expectDbError, type TestDb } from "../helpers/db";
import { makeBook, makeInstitution, makePerson } from "../helpers/fixtures";

let t: TestDb;
let A: { id: string };
let B: { id: string };
let personA: { userId: string };
let bookA: { id: string };
let bookB: { id: string };

beforeAll(async () => {
  t = await createTestDb();
  await t.asOwner(async (db) => {
    A = await makeInstitution(db, "school-a");
    B = await makeInstitution(db, "school-b");
    personA = await makePerson(db, A.id, { number: "A-1" });
    bookA = await makeBook(db, A.id, { title: "Book of A" });
    bookB = await makeBook(db, B.id, { title: "Book of B" });
  });
});
afterAll(async () => {
  await t.client.close();
});

describe("row level security", () => {
  it("shows a tenant only its own rows", async () => {
    const rows = await withTenant(t.db, { institutionId: A.id }, (tx) =>
      tx.select().from(books),
    );
    expect(rows.map((r) => r.title)).toEqual(["Book of A"]);
  });

  it("fails closed: no tenant context means zero rows", async () => {
    const rows = await t.db.select().from(books);
    expect(rows).toHaveLength(0);
  });

  it("cannot read another tenant's row even by primary key", async () => {
    const rows = await withTenant(t.db, { institutionId: A.id }, (tx) =>
      tx.select().from(books).where(sql`${books.id} = ${bookB.id}`),
    );
    expect(rows).toHaveLength(0);
  });

  it("cannot insert a row into another tenant", async () => {
    await expect(
      withTenant(t.db, { institutionId: A.id }, (tx) =>
        makeBook(tx, B.id, { title: "Smuggled" }),
      ),
    ).rejects.toThrow();
  });

  it("cannot update another tenant's row (silently matches nothing)", async () => {
    const updated = await withTenant(t.db, { institutionId: A.id }, (tx) =>
      tx
        .update(books)
        .set({ title: "Hacked" })
        .where(sql`${books.id} = ${bookB.id}`)
        .returning(),
    );
    expect(updated).toHaveLength(0);
  });

  it("composite FK forbids a loan that mixes tenants", async () => {
    await expectDbError(
      t.asOwner((db) =>
        db.insert(borrowRecords).values({
          institutionId: A.id,
          userId: personA.userId,
          bookId: bookB.id, // belongs to B
          dueDate: "2030-01-01",
        }),
      ),
      /borrow_records_book_fk|foreign key/i,
    );
  });

  it("lets a person read their own memberships without choosing a tenant", async () => {
    const rows = await withTenant(
      t.db,
      { institutionId: B.id, userId: personA.userId },
      (tx) => tx.select().from(memberships),
    );
    // B's context shows no B memberships; the self_read policy exposes A's own.
    expect(rows.map((r) => r.userId)).toEqual([personA.userId]);
  });

  it("does not let self_read be used to write", async () => {
    const updated = await withTenant(
      t.db,
      { institutionId: B.id, userId: personA.userId },
      (tx) =>
        tx
          .update(memberships)
          .set({ role: "ADMIN" })
          .where(sql`${memberships.userId} = ${personA.userId}`)
          .returning(),
    );
    expect(updated).toHaveLength(0);
  });

  it("does not leak the setting to the next transaction", async () => {
    await withTenant(t.db, { institutionId: A.id }, (tx) => tx.select().from(books));
    const after = await t.db.select().from(books);
    expect(after).toHaveLength(0);
  });

  it("denies deletes and audit updates at the privilege level", async () => {
    await expectDbError(
      withTenant(t.db, { institutionId: A.id }, (tx) => tx.execute(sql`delete from memberships`)),
      /permission denied/i,
    );
    await expectDbError(
      withTenant(t.db, { institutionId: A.id }, (tx) =>
        tx.execute(sql`update audit_logs set action = 'x'`),
      ),
      /permission denied/i,
    );
  });
});
