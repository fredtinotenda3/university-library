import "server-only";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { computeBorrowState, type BorrowState } from "@/modules/library/borrow-state";
import { getActiveLoan, listUserLoans } from "@/modules/library/service";
import { formatDate } from "@/platform/time";

/** Everything a page needs, in ONE tenant-scoped transaction (one pooled connection). */
export function inTenant<T>(ctx: AuthContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, fn);
}

export async function borrowStateFor(
  tx: Tx,
  ctx: AuthContext,
  book: Pick<Book, "id" | "availableCopies">,
): Promise<{ state: BorrowState; dueDateLabel?: string }> {
  const [activeLoan, loans] = await Promise.all([
    getActiveLoan(tx, ctx.userId, book.id),
    listUserLoans(tx, ctx.userId, ctx.timezone),
  ]);
  const state = computeBorrowState({
    status: ctx.status,
    availableCopies: book.availableCopies,
    activeLoan,
    activeCount: loans.active.length,
    maxActiveLoans: ctx.maxActiveLoans,
    hasOverdue: loans.active.some((l) => l.isOverdue),
  });
  return { state, dueDateLabel: activeLoan ? formatDate(activeLoan.dueDate) : undefined };
}
