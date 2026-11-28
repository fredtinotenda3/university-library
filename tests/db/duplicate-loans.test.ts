import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import type { Query } from "../../scripts/lib/baseline";
import { closeDuplicateLoans, findDuplicateLoans } from "../../scripts/lib/duplicate-loans";
import { applyMigration, migrationFiles } from "../helpers/db";

const clients: PGlite[] = [];
afterAll(async () => { await Promise.all(clients.map((c) => c.close())); });

async function legacy() {
  const c = new PGlite();
  clients.push(c);
  const files = migrationFiles();
  for (const f of files.slice(0, -1)) await applyMigration(c, f);
  const q: Query = async (s, p) => (p ? c.query(s, p as any[]) : c.query(s)) as any;
  return { c, q, tenancy: files.at(-1)! };
}

const seed = `
  insert into users(id,full_name,email,university_id,password,university_card,status,role)
    values ('00000000-0000-0000-0000-000000000001','U','u@x.test',1,'h','/c','APPROVED','USER');
  insert into books(id,title,author,genre,rating,cover_url,cover_color,description,total_copies,available_copies,video_url,summary)
    values ('00000000-0000-0000-0000-0000000000b1','Dune','A','G',4,'/c','#000000','d',3,1,'/v','s');
  insert into borrow_records(id,user_id,book_id,borrow_date,due_date,status) values
    ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','2025-01-01','2025-01-08','BORROWED'),
    ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','2025-01-02','2025-01-09','BORROWED');`;

describe("duplicate loan cleanup", () => {
  it("lists duplicates, closes all but the oldest, and unblocks the tenancy migration", async () => {
    const blocked = await legacy();
    await blocked.c.exec(seed);
    await expect(applyMigration(blocked.c, blocked.tenancy)).rejects.toThrow(/duplicate active loans/);

    const { c, q, tenancy } = await legacy();
    await c.exec(seed);
    const rows = await findDuplicateLoans(q);
    expect(rows.map((r) => r.keep)).toEqual([true, false]);

    expect(await closeDuplicateLoans(q)).toBe(1);
    expect(await findDuplicateLoans(q)).toHaveLength(0);
    await applyMigration(c, tenancy);

    const b = await c.query<{ available_copies: number }>(`select available_copies from books`);
    expect(b.rows[0]!.available_copies).toBe(2); // 3 copies - 1 remaining active loan
  });
});
