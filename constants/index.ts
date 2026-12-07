export const navigationLinks = [
  { href: "/", label: "Home" },
  { href: "/library", label: "Library" },
  { href: "/my-classes", label: "My Classes" },
  { href: "/timetable", label: "Timetable" },
  { href: "/my-grades", label: "My Grades" },
  { href: "/my-fees", label: "My Fees" },
  { href: "/my-profile", label: "My Profile" },
] as const;

export const adminSideBarLinks = [
  { img: "/icons/admin/home.svg", route: "/admin", text: "Home" },
  { img: "/icons/admin/book.svg", route: "/admin/books", text: "Books", permission: "books:manage" },
  { img: "/icons/admin/bookmark.svg", route: "/admin/borrow-records", text: "Loans", permission: "loans:manage" },
  { img: "/icons/admin/user.svg", route: "/admin/account-requests", text: "Account Requests", permission: "members:review" },
  { img: "/icons/admin/users.svg", route: "/admin/users", text: "Members", permission: "members:review" },
  { img: "/icons/admin/user.svg", route: "/admin/import", text: "Import members", permission: "members:manage" },
  { img: "/icons/admin/users.svg", route: "/admin/academics", text: "Academics", permission: "academics:manage" },
  { img: "/icons/admin/bookmark.svg", route: "/admin/classes", text: "Classes", permission: "academics:manage" },
  { img: "/icons/admin/users.svg", route: "/admin/guardians", text: "Parents", permission: "academics:manage" },
  { img: "/icons/admin/bookmark.svg", route: "/admin/fees", text: "Fees", permission: "fees:manage" },
  { img: "/icons/admin/home.svg", route: "/admin/insights", text: "Reports", permission: "reports:read" },
  { img: "/icons/admin/audit.svg", route: "/admin/privacy", text: "Data protection", permission: "privacy:manage" },
  { img: "/icons/admin/audit.svg", route: "/admin/audit", text: "Activity log", permission: "audit:read" },
  { img: "/icons/admin/settings.svg", route: "/admin/settings", text: "Settings", permission: "institution:manage" },
] as const satisfies readonly { img: string; route: string; text: string; permission?: "audit:read" | "institution:manage" | "academics:manage" | "fees:manage" | "members:manage" | "members:review" | "books:manage" | "loans:manage" | "reports:read" | "privacy:manage" }[];

export const FIELD_NAMES = {
  fullName: "Full name",
  email: "Email",
  memberNumber: "Student / staff ID number",
  password: "Password",
  idDocumentPath: "Upload ID card",
} as const;

export const FIELD_TYPES = {
  fullName: "text",
  email: "email",
  memberNumber: "text",
  password: "password",
} as const;

export const FIELD_AUTOCOMPLETE = {
  fullName: "name",
  email: "email",
  memberNumber: "off",
  password: "new-password",
} as const;
