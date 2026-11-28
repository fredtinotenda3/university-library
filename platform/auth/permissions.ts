export const ROLES = ["MEMBER", "LIBRARIAN", "ADMIN"] as const;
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
  | "admin:access";

const MEMBER: Permission[] = ["library:read", "library:borrow"];
const LIBRARIAN: Permission[] = [
  ...MEMBER,
  "admin:access",
  "books:manage",
  "loans:manage",
  "members:review",
];
const ADMIN: Permission[] = [
  ...LIBRARIAN,
  "members:manage",
  "audit:read",
  "institution:manage",
];

const GRANTS: Record<Role, ReadonlySet<Permission>> = {
  MEMBER: new Set(MEMBER),
  LIBRARIAN: new Set(LIBRARIAN),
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
  LIBRARIAN: "Librarian",
  ADMIN: "Administrator",
};
