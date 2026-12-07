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

describe("academics permissions", () => {
  it("lets approved members read academics but only administrators manage it", () => {
    expect(can("MEMBER", "APPROVED", "academics:read")).toBe(true);
    expect(can("MEMBER", "APPROVED", "academics:manage")).toBe(false);
    expect(can("LIBRARIAN", "APPROVED", "academics:manage")).toBe(false);
    expect(can("ADMIN", "APPROVED", "academics:manage")).toBe(true);
  });
  it("gives pending and rejected people no academic access", () => {
    expect(can("MEMBER", "PENDING", "academics:read")).toBe(false);
    expect(can("ADMIN", "PENDING", "academics:manage")).toBe(false);
    expect(can("ADMIN", "REJECTED", "academics:read")).toBe(false);
  });
});

describe("teacher role", () => {
  it("lets teachers teach and record attendance but not manage academics or the library", () => {
    expect(can("TEACHER", "APPROVED", "classes:teach")).toBe(true);
    expect(can("TEACHER", "APPROVED", "attendance:record")).toBe(true);
    expect(can("TEACHER", "APPROVED", "academics:read")).toBe(true);
    expect(can("TEACHER", "APPROVED", "academics:manage")).toBe(false);
    expect(can("TEACHER", "APPROVED", "admin:access")).toBe(false);
    expect(can("TEACHER", "APPROVED", "books:manage")).toBe(false);
  });
  it("gives members and librarians no teaching rights, and pending teachers none either", () => {
    expect(can("MEMBER", "APPROVED", "attendance:record")).toBe(false);
    expect(can("LIBRARIAN", "APPROVED", "classes:teach")).toBe(false);
    expect(can("TEACHER", "PENDING", "attendance:record")).toBe(false);
    expect(can("ADMIN", "APPROVED", "attendance:record")).toBe(true);
  });
});

describe("grades permission", () => {
  it("is held by teachers and administrators only", () => {
    expect(can("TEACHER", "APPROVED", "grades:record")).toBe(true);
    expect(can("ADMIN", "APPROVED", "grades:record")).toBe(true);
    expect(can("MEMBER", "APPROVED", "grades:record")).toBe(false);
    expect(can("LIBRARIAN", "APPROVED", "grades:record")).toBe(false);
    expect(can("TEACHER", "PENDING", "grades:record")).toBe(false);
  });
});

describe("fees permission", () => {
  it("is held by administrators only, and only once approved", () => {
    expect(can("ADMIN", "APPROVED", "fees:manage")).toBe(true);
    expect(can("LIBRARIAN", "APPROVED", "fees:manage")).toBe(false);
    expect(can("TEACHER", "APPROVED", "fees:manage")).toBe(false);
    expect(can("MEMBER", "APPROVED", "fees:manage")).toBe(false);
    expect(can("ADMIN", "PENDING", "fees:manage")).toBe(false);
    expect(can("ADMIN", "REJECTED", "fees:manage")).toBe(false);
  });
});

describe("bursar role", () => {
  it("runs the fees office and sees reports, and nothing else administrative", () => {
    for (const p of ["admin:access", "fees:manage", "fees:export", "reports:read", "library:borrow", "academics:read"] as const) {
      expect(can("BURSAR", "APPROVED", p)).toBe(true);
    }
    for (const p of ["members:manage", "members:review", "books:manage", "loans:manage", "academics:manage", "audit:read", "institution:manage", "privacy:manage", "grades:record", "classes:teach"] as const) {
      expect(can("BURSAR", "APPROVED", p)).toBe(false);
    }
  });
  it("gives nothing until approved", () => {
    expect(can("BURSAR", "PENDING", "fees:manage")).toBe(false);
    expect(can("BURSAR", "REJECTED", "fees:export")).toBe(false);
  });
  it("keeps data protection and exports with the administrator, and keeps others out", () => {
    for (const p of ["fees:export", "reports:read", "privacy:manage"] as const) expect(can("ADMIN", "APPROVED", p)).toBe(true);
    for (const role of ["MEMBER", "TEACHER", "LIBRARIAN"] as const) {
      for (const p of ["fees:export", "reports:read", "privacy:manage"] as const) expect(can(role, "APPROVED", p)).toBe(false);
    }
  });
});
