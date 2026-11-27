import type { MembershipStatus } from "@/platform/auth/permissions";

export type BorrowState =
  | { kind: "ready" }
  | { kind: "unavailable" }
  | { kind: "pending" }
  | { kind: "rejected" }
  | { kind: "on-loan"; dueDate: string }
  | { kind: "limit"; max: number }
  | { kind: "overdue" };

export interface BorrowStateInput {
  status: MembershipStatus;
  availableCopies: number;
  activeLoan: { dueDate: string } | null;
  activeCount: number;
  maxActiveLoans: number;
  hasOverdue: boolean;
}

/**
 * What the borrow button should say for this member and book. Pure so it can be
 * unit tested; the server re-validates every rule inside the transaction, so
 * this only drives the UI and can never grant anything.
 */
export function computeBorrowState(i: BorrowStateInput): BorrowState {
  if (i.status === "REJECTED") return { kind: "rejected" };
  if (i.status === "PENDING") return { kind: "pending" };
  if (i.activeLoan) return { kind: "on-loan", dueDate: i.activeLoan.dueDate };
  if (i.hasOverdue) return { kind: "overdue" };
  if (i.availableCopies <= 0) return { kind: "unavailable" };
  if (i.activeCount >= i.maxActiveLoans) {
    return { kind: "limit", max: i.maxActiveLoans };
  }
  return { kind: "ready" };
}
