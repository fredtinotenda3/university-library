import type { Query } from "./baseline";

export type DuplicateLoan = {
  id: string; user_id: string; book_id: string; title: string; borrow_date: string; keep: boolean;
};

const DUPES = `
  with ranked as (
    select r.id, r.user_id, r.book_id, r.borrow_date,
           row_number() over (partition by r.user_id, r.book_id order by r.borrow_date, r.id) as rn
    from borrow_records r
    where r.status = 'BORROWED'
  )
  select k.id, k.user_id, k.book_id, b.title, k.borrow_date::text as borrow_date, (k.rn = 1) as keep
  from ranked k
  join books b on b.id = k.book_id
  where (k.user_id, k.book_id) in (
    select user_id, book_id from ranked where rn > 1
  )
  order by k.user_id, k.book_id, k.rn`;

/** Lists duplicate active loans (same user + same title). Keeps the oldest loan of each group. */
export async function findDuplicateLoans(q: Query): Promise<DuplicateLoan[]> {
  return (await q(DUPES)).rows as DuplicateLoan[];
}

/**
 * Marks every duplicate except the oldest as RETURNED today, in one statement
 * (atomic). Stock is recomputed by the tenancy migration, so no counters are touched.
 */
export async function closeDuplicateLoans(q: Query): Promise<number> {
  const res = await q(
    `with ranked as (
       select id, row_number() over (partition by user_id, book_id order by borrow_date, id) as rn
       from borrow_records where status = 'BORROWED'
     )
     update borrow_records r set status = 'RETURNED', return_date = current_date
     from ranked k where r.id = k.id and k.rn > 1
     returning r.id`,
  );
  return res.rows.length;
}
