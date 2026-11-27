import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  books,
  borrowRecords,
  institutions,
  memberships,
  users,
} from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isCheckViolation, isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import { addDays, daysBetween, todayIn } from "@/platform/time";

export const PAGE_SIZE = 12;

/* ------------------------------ reading ---------------------------------- */

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface BookFilters {
  q?: string;
  genre?: string;
  availableOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export async function listBooks(tx: Tx, f: BookFilters = {}) {
  const pageSize = Math.min(Math.max(f.pageSize ?? PAGE_SIZE, 1), 100);
  const page = Math.max(f.page ?? 1, 1);

  const conditions: SQL[] = [];
  const q = f.q?.trim();
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(
      or(
        ilike(books.title, pattern),
        ilike(books.author, pattern),
        ilike(books.genre, pattern),
      )!,
    );
  }
  if (f.genre) conditions.push(eq(books.genre, f.genre));
  if (f.availableOnly) conditions.push(gt(books.availableCopies, 0));
  const where = conditions.length ? and(...conditions) : undefined;

  const [items, [{ total }]] = await Promise.all([
    tx
      .select()
      .from(books)
      .where(where)
      .orderBy(desc(books.createdAt), asc(books.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    tx.select({ total: count() }).from(books).where(where),
  ]);

  return {
    items,
    total,
    page,
    pageSize,
    pageCount: Math.max(Math.ceil(total / pageSize), 1),
  };
}

export async function listGenres(tx: Tx): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ genre: books.genre })
    .from(books)
    .orderBy(asc(books.genre));
  return rows.map((r) => r.genre);
}

export async function getBook(tx: Tx, id: string) {
  const [book] = await tx.select().from(books).where(eq(books.id, id)).limit(1);
  return book ?? null;
}

export async function latestBooks(tx: Tx, limit = 10) {
  return tx.select().from(books).orderBy(desc(books.createdAt)).limit(limit);
}

export interface Loan {
  id: string;
  bookId: string;
  title: string;
  author: string;
  genre: string;
  coverUrl: string;
  coverColor: string;
  borrowDate: Date;
  dueDate: string;
  returnDate: string | null;
  status: "BORROWED" | "RETURNED";
  /** Days until due (negative when overdue). Only meaningful while BORROWED. */
  daysLeft: number;
  isOverdue: boolean;
}

const loanSelect = {
  id: borrowRecords.id,
  bookId: borrowRecords.bookId,
  title: books.title,
  author: books.author,
  genre: books.genre,
  coverUrl: books.coverUrl,
  coverColor: books.coverColor,
  borrowDate: borrowRecords.borrowDate,
  dueDate: borrowRecords.dueDate,
  returnDate: borrowRecords.returnDate,
  status: borrowRecords.status,
};

function toLoan(row: Omit<Loan, "daysLeft" | "isOverdue">, today: string): Loan {
  const daysLeft = daysBetween(today, row.dueDate);
  return {
    ...row,
    daysLeft,
    isOverdue: row.status === "BORROWED" && daysLeft < 0,
  };
}

export async function listUserLoans(
  tx: Tx,
  userId: string,
  timezone: string,
): Promise<{ active: Loan[]; history: Loan[] }> {
  const today = todayIn(timezone);
  const rows = await tx
    .select(loanSelect)
    .from(borrowRecords)
    .innerJoin(books, eq(books.id, borrowRecords.bookId))
    .where(eq(borrowRecords.userId, userId))
    .orderBy(desc(borrowRecords.borrowDate))
    .limit(200);

  const loans = rows.map((r) => toLoan(r, today));
  return {
    active: loans
      .filter((l) => l.status === "BORROWED")
      .sort((a, b) => a.daysLeft - b.daysLeft),
    history: loans.filter((l) => l.status === "RETURNED"),
  };
}

export async function getActiveLoan(tx: Tx, userId: string, bookId: string) {
  const [row] = await tx
    .select({ id: borrowRecords.id, dueDate: borrowRecords.dueDate })
    .from(borrowRecords)
    .where(
      and(
        eq(borrowRecords.userId, userId),
        eq(borrowRecords.bookId, bookId),
        eq(borrowRecords.status, "BORROWED"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function countActiveLoans(tx: Tx, userId: string) {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(borrowRecords)
    .where(
      and(eq(borrowRecords.userId, userId), eq(borrowRecords.status, "BORROWED")),
    );
  return n;
}

export type LoanFilter = "active" | "overdue" | "returned" | "all";

export interface AdminLoan extends Loan {
  memberName: string;
  memberEmail: string;
  memberNumber: string;
}

export async function listAdminLoans(
  tx: Tx,
  opts: { filter: LoanFilter; page?: number; timezone: string; pageSize?: number },
) {
  const pageSize = opts.pageSize ?? 20;
  const page = Math.max(opts.page ?? 1, 1);
  const today = todayIn(opts.timezone);

  const where =
    opts.filter === "active"
      ? eq(borrowRecords.status, "BORROWED")
      : opts.filter === "overdue"
        ? and(eq(borrowRecords.status, "BORROWED"), lt(borrowRecords.dueDate, today))
        : opts.filter === "returned"
          ? eq(borrowRecords.status, "RETURNED")
          : undefined;

  const [rows, [{ total }]] = await Promise.all([
    tx
      .select({
        ...loanSelect,
        memberName: users.fullName,
        memberEmail: users.email,
        memberNumber: memberships.memberNumber,
      })
      .from(borrowRecords)
      .innerJoin(books, eq(books.id, borrowRecords.bookId))
      .innerJoin(users, eq(users.id, borrowRecords.userId))
      .innerJoin(
        memberships,
        and(
          eq(memberships.userId, borrowRecords.userId),
          eq(memberships.institutionId, borrowRecords.institutionId),
        ),
      )
      .where(where)
      .orderBy(
        opts.filter === "returned"
          ? desc(borrowRecords.returnDate)
          : asc(borrowRecords.dueDate),
        asc(borrowRecords.id),
      )
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    tx.select({ total: count() }).from(borrowRecords).where(where),
  ]);

  const items: AdminLoan[] = rows.map((r) => ({ ...toLoan(r, today), ...pick(r) }));
  return {
    items,
    total,
    page,
    pageSize,
    pageCount: Math.max(Math.ceil(total / pageSize), 1),
  };
}

const pick = (r: {
  memberName: string;
  memberEmail: string;
  memberNumber: string;
}) => ({
  memberName: r.memberName,
  memberEmail: r.memberEmail,
  memberNumber: r.memberNumber,
});

export async function dashboardStats(tx: Tx, timezone: string) {
  const today = todayIn(timezone);
  const [[b], [m], [pending], [active], [overdue]] = await Promise.all([
    tx
      .select({
        titles: count(),
        copies: sql<number>`coalesce(sum(${books.totalCopies}), 0)::int`,
        available: sql<number>`coalesce(sum(${books.availableCopies}), 0)::int`,
      })
      .from(books),
    tx
      .select({ n: count() })
      .from(memberships)
      .where(eq(memberships.status, "APPROVED")),
    tx
      .select({ n: count() })
      .from(memberships)
      .where(eq(memberships.status, "PENDING")),
    tx
      .select({ n: count() })
      .from(borrowRecords)
      .where(eq(borrowRecords.status, "BORROWED")),
    tx
      .select({ n: count() })
      .from(borrowRecords)
      .where(
        and(eq(borrowRecords.status, "BORROWED"), lt(borrowRecords.dueDate, today)),
      ),
  ]);
  return {
    titles: b.titles,
    copies: b.copies,
    availableCopies: b.available,
    members: m.n,
    pendingMembers: pending.n,
    activeLoans: active.n,
    overdueLoans: overdue.n,
  };
}

/* ------------------------------ borrowing -------------------------------- */

export interface BorrowParams {
  institutionId: string;
  userId: string;
  bookId: string;
  now?: Date;
}

/**
 * Borrow one copy, atomically.
 *
 * Correctness rests on three database-level guarantees, not on read-then-write
 * application logic (which is what allowed over-lending before):
 *  1. The membership row is locked FOR UPDATE, serialising a member's own
 *     concurrent requests so the loan limit cannot be raced.
 *  2. `UPDATE ... SET available = available - 1 WHERE available > 0` is a single
 *     atomic statement; two members can never take the last copy.
 *  3. A partial unique index forbids two active loans of one title per member.
 */
export async function borrowBook(tx: Tx, p: BorrowParams) {
  const [member] = await tx
    .select({ status: memberships.status })
    .from(memberships)
    .where(
      and(
        eq(memberships.userId, p.userId),
        eq(memberships.institutionId, p.institutionId),
      ),
    )
    .for("update")
    .limit(1);

  if (!member) throw new DomainError("NOT_A_MEMBER", "You are not a member of this library.");
  if (member.status !== "APPROVED") {
    throw new DomainError(
      "NOT_APPROVED",
      "Your account is awaiting approval. You can borrow once the librarian approves it.",
    );
  }

  const [inst] = await tx
    .select({
      loanDays: institutions.loanDays,
      maxActiveLoans: institutions.maxActiveLoans,
      timezone: institutions.timezone,
    })
    .from(institutions)
    .where(eq(institutions.id, p.institutionId))
    .limit(1);
  if (!inst) throw new DomainError("NO_INSTITUTION", "Institution not found.");

  const today = todayIn(inst.timezone, p.now);

  const [{ overdue }] = await tx
    .select({ overdue: count() })
    .from(borrowRecords)
    .where(
      and(
        eq(borrowRecords.userId, p.userId),
        eq(borrowRecords.status, "BORROWED"),
        lt(borrowRecords.dueDate, today),
      ),
    );
  if (overdue > 0) {
    throw new DomainError(
      "HAS_OVERDUE",
      "Please return your overdue books before borrowing more.",
    );
  }

  const active = await countActiveLoans(tx, p.userId);
  if (active >= inst.maxActiveLoans) {
    throw new DomainError(
      "LOAN_LIMIT",
      `You have reached the limit of ${inst.maxActiveLoans} books on loan.`,
    );
  }

  const [taken] = await tx
    .update(books)
    .set({ availableCopies: sql`${books.availableCopies} - 1` })
    .where(and(eq(books.id, p.bookId), gt(books.availableCopies, 0)))
    .returning({ id: books.id });

  if (!taken) {
    const exists = await getBook(tx, p.bookId);
    throw exists
      ? new DomainError("UNAVAILABLE", "No copies are available right now.")
      : new DomainError("NOT_FOUND", "That book could not be found.");
  }

  const dueDate = addDays(today, inst.loanDays);
  try {
    const [record] = await tx
      .insert(borrowRecords)
      .values({
        institutionId: p.institutionId,
        userId: p.userId,
        bookId: p.bookId,
        dueDate,
      })
      .returning({ id: borrowRecords.id });

    await recordAudit(tx, {
      institutionId: p.institutionId,
      actorUserId: p.userId,
      action: "loan.created",
      entityType: "borrow_record",
      entityId: record.id,
      metadata: { bookId: p.bookId, dueDate },
    });

    return { recordId: record.id, dueDate };
  } catch (error) {
    if (isUniqueViolation(error, "borrow_records_one_active_loan_idx")) {
      throw new DomainError("ALREADY_BORROWED", "You already have this book on loan.");
    }
    throw error;
  }
}

export interface ReturnParams {
  institutionId: string;
  recordId: string;
  actorUserId: string;
  timezone: string;
  now?: Date;
}

export async function returnBook(tx: Tx, p: ReturnParams) {
  const [rec] = await tx
    .update(borrowRecords)
    .set({ status: "RETURNED", returnDate: todayIn(p.timezone, p.now) })
    .where(
      and(eq(borrowRecords.id, p.recordId), eq(borrowRecords.status, "BORROWED")),
    )
    .returning({ bookId: borrowRecords.bookId, userId: borrowRecords.userId });

  if (!rec) {
    throw new DomainError("NOT_ACTIVE", "That loan is not active (it may already be returned).");
  }

  await tx
    .update(books)
    .set({ availableCopies: sql`${books.availableCopies} + 1` })
    .where(eq(books.id, rec.bookId));

  await recordAudit(tx, {
    institutionId: p.institutionId,
    actorUserId: p.actorUserId,
    action: "loan.returned",
    entityType: "borrow_record",
    entityId: p.recordId,
    metadata: { bookId: rec.bookId, memberId: rec.userId },
  });

  return rec;
}

/* ------------------------------ catalogue admin -------------------------- */

export interface BookInput {
  title: string;
  author: string;
  genre: string;
  rating: number;
  coverUrl: string;
  coverColor: string;
  description: string;
  totalCopies: number;
  videoUrl: string;
  summary: string;
}

export async function createBook(
  tx: Tx,
  p: { institutionId: string; actorUserId: string; input: BookInput },
) {
  const [book] = await tx
    .insert(books)
    .values({
      ...p.input,
      institutionId: p.institutionId,
      availableCopies: p.input.totalCopies,
    })
    .returning();

  await recordAudit(tx, {
    institutionId: p.institutionId,
    actorUserId: p.actorUserId,
    action: "book.created",
    entityType: "book",
    entityId: book.id,
    metadata: { title: book.title, totalCopies: book.totalCopies },
  });
  return book;
}

export async function updateBook(
  tx: Tx,
  p: {
    institutionId: string;
    actorUserId: string;
    bookId: string;
    input: BookInput;
  },
) {
  const [current] = await tx
    .select({ total: books.totalCopies, available: books.availableCopies })
    .from(books)
    .where(eq(books.id, p.bookId))
    .for("update")
    .limit(1);
  if (!current) throw new DomainError("NOT_FOUND", "That book could not be found.");

  const onLoan = current.total - current.available;
  if (p.input.totalCopies < onLoan) {
    throw new DomainError(
      "COPIES_BELOW_LOANED",
      `${onLoan} ${onLoan === 1 ? "copy is" : "copies are"} currently on loan, so total copies cannot be lower than ${onLoan}.`,
    );
  }

  try {
    const [book] = await tx
      .update(books)
      .set({
        ...p.input,
        availableCopies: p.input.totalCopies - onLoan,
      })
      .where(eq(books.id, p.bookId))
      .returning();

    await recordAudit(tx, {
      institutionId: p.institutionId,
      actorUserId: p.actorUserId,
      action: "book.updated",
      entityType: "book",
      entityId: p.bookId,
      metadata: { title: book.title, totalCopies: book.totalCopies },
    });
    return book;
  } catch (error) {
    if (isCheckViolation(error, "books_copies_consistent")) {
      throw new DomainError("COPIES_INVALID", "Copy counts are inconsistent.");
    }
    throw error;
  }
}
