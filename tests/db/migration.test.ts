import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { applyMigration, migrationFiles } from "../helpers/db";

const clients: PGlite[] = [];
afterAll(async () => {
  await Promise.all(clients.map((c) => c.close()));
});

async function legacyDb() {
  const client = new PGlite();
  clients.push(client);
  const files = migrationFiles();
  const m2 = files[files.length - 1]!;
  for (const f of files.slice(0, -1)) await applyMigration(client, f);
  return { client, m2 };
}

const bookSql = (total: number, available: number) => `
  insert into books(title,author,genre,rating,cover_url,cover_color,description,total_copies,available_copies,video_url,summary)
  values('T','A','G',4,'/c','#000000','d',${total},${available},'/v','s')`;

describe("tenancy migration on existing production-shaped data", () => {
  it("adopts legacy rows into a default institution and keeps roles/status", async () => {
    const { client, m2 } = await legacyDb();
    await client.exec(`
      insert into users(full_name,email,university_id,password,university_card,status,role) values
        ('Admin','a@x.test',111,'h','/ids/a','APPROVED','ADMIN'),
        ('Student','b@x.test',222,'h','/ids/b','PENDING','USER');
    `);
    await client.exec(bookSql(3, 3));
    await applyMigration(client, m2);

    const members = await client.query<{
      member_number: string; role: string; status: string; id_document_path: string;
    }>(`select member_number, role, status, id_document_path from memberships order by member_number`);
    expect(members.rows).toEqual([
      { member_number: "111", role: "ADMIN", status: "APPROVED", id_document_path: "/ids/a" },
      { member_number: "222", role: "MEMBER", status: "PENDING", id_document_path: "/ids/b" },
    ]);

    const orphan = await client.query(`select 1 from books where institution_id is null`);
    expect(orphan.rows).toHaveLength(0);
  });

  it("repairs available_copies that the old racy borrow flow corrupted", async () => {
    const { client, m2 } = await legacyDb();
    await client.exec(`insert into users(full_name,email,university_id,password,university_card) values('S','s@x.test',1,'h','/i')`);
    // 3 copies, but available was decremented to 0 although only one loan exists.
    await client.exec(bookSql(3, 0));
    await client.exec(`insert into borrow_records(user_id,book_id,due_date) select u.id,b.id,'2030-01-01' from users u, books b`);
    await applyMigration(client, m2);
    const r = await client.query<{ available_copies: number }>(`select available_copies from books`);
    expect(r.rows[0].available_copies).toBe(2);
  });

  it("aborts with an actionable message when duplicate active loans exist", async () => {
    const { client, m2 } = await legacyDb();
    await client.exec(`insert into users(full_name,email,university_id,password,university_card) values('S','s@x.test',1,'h','/i')`);
    await client.exec(bookSql(3, 1));
    const dup = `insert into borrow_records(user_id,book_id,due_date) select u.id,b.id,'2030-01-01' from users u, books b`;
    await client.exec(dup);
    await client.exec(dup);
    await expect(applyMigration(client, m2)).rejects.toThrow(/duplicate active loans/i);
  });
});
