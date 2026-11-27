import { describe, expect, it } from "vitest";
import { computeBorrowState, type BorrowStateInput } from "@/modules/library/borrow-state";

const base: BorrowStateInput = {
  status: "APPROVED",
  availableCopies: 2,
  activeLoan: null,
  activeCount: 0,
  maxActiveLoans: 5,
  hasOverdue: false,
};
const state = (o: Partial<BorrowStateInput>) => computeBorrowState({ ...base, ...o }).kind;

describe("computeBorrowState", () => {
  it("is ready for an approved member with stock", () => expect(state({})).toBe("ready"));
  it("explains pending and rejected accounts first", () => {
    expect(state({ status: "PENDING", availableCopies: 0 })).toBe("pending");
    expect(state({ status: "REJECTED" })).toBe("rejected");
  });
  it("shows an existing loan before stock", () =>
    expect(state({ activeLoan: { dueDate: "2030-01-01" }, availableCopies: 0 })).toBe("on-loan"));
  it("prioritises overdue over availability", () =>
    expect(state({ hasOverdue: true, availableCopies: 0 })).toBe("overdue"));
  it("reports unavailable and limit", () => {
    expect(state({ availableCopies: 0 })).toBe("unavailable");
    expect(state({ activeCount: 5 })).toBe("limit");
  });
});
