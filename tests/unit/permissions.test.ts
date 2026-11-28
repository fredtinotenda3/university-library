import { describe, expect, it } from "vitest";
import { can } from "@/platform/auth/permissions";

describe("permissions", () => {
  it("lets approved members browse and borrow only", () => {
    expect(can("MEMBER", "APPROVED", "library:borrow")).toBe(true);
    expect(can("MEMBER", "APPROVED", "books:manage")).toBe(false);
    expect(can("MEMBER", "APPROVED", "admin:access")).toBe(false);
  });
  it("limits pending members to read-only", () => {
    expect(can("MEMBER", "PENDING", "library:read")).toBe(true);
    expect(can("MEMBER", "PENDING", "library:borrow")).toBe(false);
    // Role is irrelevant until approved: a pending "ADMIN" has no power.
    expect(can("ADMIN", "PENDING", "members:manage")).toBe(false);
  });
  it("denies everything to rejected members", () => {
    expect(can("ADMIN", "REJECTED", "library:read")).toBe(false);
  });
  it("separates librarian and administrator duties", () => {
    expect(can("LIBRARIAN", "APPROVED", "loans:manage")).toBe(true);
    expect(can("LIBRARIAN", "APPROVED", "members:manage")).toBe(false);
    expect(can("ADMIN", "APPROVED", "members:manage")).toBe(true);
    expect(can("ADMIN", "APPROVED", "audit:read")).toBe(true);
  });
  it("keeps institution settings and the activity log administrator-only", () => {
    expect(can("ADMIN", "APPROVED", "institution:manage")).toBe(true);
    expect(can("LIBRARIAN", "APPROVED", "institution:manage")).toBe(false);
    expect(can("LIBRARIAN", "APPROVED", "audit:read")).toBe(false);
    expect(can("MEMBER", "APPROVED", "institution:manage")).toBe(false);
    expect(can("ADMIN", "PENDING", "institution:manage")).toBe(false);
  });
});
