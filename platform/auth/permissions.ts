export const ROLES = ["MEMBER", "TEACHER", "LIBRARIAN", "BURSAR", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const MEMBERSHIP_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export type Permission =
  | "library:read"
  | "library:borrow"
  | "books:manage"
  | "loans:manage"
  | "members:review"
  | "members:manage"
  | "audit:read"
  | "institution:manage"
  | "academics:read"
  | "academics:manage"
  | "fees:manage"
  | "fees:export"
  | "reports:read"
  | "privacy:manage"
  | "announcements:post"
  | "classes:teach"
  | "attendance:record"
  | "grades:record"
  | "admin:access";

const MEMBER: Permission[] = ["library:read", "library:borrow", "academics:read"];
const TEACHER: Permission[] = [...MEMBER, "classes:teach", "attendance:record", "grades:record", "announcements:post"];
const LIBRARIAN: Permission[] = [
  ...MEMBER,
  "admin:access",
  "books:manage",
  "loans:manage",
  "members:review",
];
/** Runs the fees office: charges, payments, exports and the financial overview. Nothing else. */
const BURSAR: Permission[] = [...MEMBER, "admin:access", "fees:manage", "fees:export", "reports:read"];
const ADMIN: Permission[] = [
  ...LIBRARIAN,
  "classes:teach",
  "attendance:record",
  "grades:record",
  "members:manage",
  "audit:read",
  "institution:manage",
  "academics:manage",
  "fees:manage",
  "fees:export",
  "reports:read",
  "privacy:manage",
  "announcements:post",
];

const GRANTS: Record<Role, ReadonlySet<Permission>> = {
  MEMBER: new Set(MEMBER),
  TEACHER: new Set(TEACHER),
  LIBRARIAN: new Set(LIBRARIAN),
  BURSAR: new Set(BURSAR),
  ADMIN: new Set(ADMIN),
};

/** Until a membership is approved the person can only browse. */
const PENDING_GRANTS: ReadonlySet<Permission> = new Set(["library:read"]);

export function can(
  role: Role,
  status: MembershipStatus,
  permission: Permission,
): boolean {
  if (status === "REJECTED") return false;
  if (status === "PENDING") return PENDING_GRANTS.has(permission);
  return GRANTS[role].has(permission);
}

export const ROLE_LABEL: Record<Role, string> = {
  MEMBER: "Member",
  TEACHER: "Teacher",
  LIBRARIAN: "Librarian",
  BURSAR: "Bursar",
  ADMIN: "Administrator",
};
