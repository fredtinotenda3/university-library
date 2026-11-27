import type { MembershipStatus } from "@/platform/auth/permissions";

export default function StatusBanner({ status }: { status: MembershipStatus }) {
  if (status === "APPROVED") return null;
  const pending = status === "PENDING";
  return (
    <div role="status" className="mb-8 rounded-xl border border-primary/40 bg-dark-300 px-5 py-4 text-light-100">
      <p className="font-semibold text-primary">{pending ? "Your account is awaiting approval" : "Registration not approved"}</p>
      <p className="mt-1 text-sm">
        {pending
          ? "A librarian is verifying your ID. You can browse the catalogue now and borrow once you are approved."
          : "We could not verify your registration. Please contact the library desk."}
      </p>
    </div>
  );
}
