export const navigationLinks = [
  { href: "/", label: "Home" },
  { href: "/library", label: "Library" },
  { href: "/my-profile", label: "My Profile" },
] as const;

export const adminSideBarLinks = [
  { img: "/icons/admin/home.svg", route: "/admin", text: "Home" },
  { img: "/icons/admin/book.svg", route: "/admin/books", text: "Books" },
  { img: "/icons/admin/bookmark.svg", route: "/admin/borrow-records", text: "Loans" },
  { img: "/icons/admin/user.svg", route: "/admin/account-requests", text: "Account Requests" },
  { img: "/icons/admin/users.svg", route: "/admin/users", text: "Members" },
] as const;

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
