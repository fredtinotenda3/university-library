import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import LoanCard from "@/components/LoanCard";
import DeleteAccount from "@/components/profile/DeleteAccount";
import { requireContext } from "@/platform/auth/context";
import { ROLE_LABEL } from "@/platform/auth/permissions";
import { listUserLoans } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";

export const metadata: Metadata = { title: "My profile" };

const TONE = { APPROVED: "green", PENDING: "amber", REJECTED: "red" } as const;

const Page = async () => {
  const ctx = await requireContext();
  const { active, history } = await inTenant(ctx, (tx) => listUserLoans(tx, ctx.userId, ctx.timezone));

  return (
    <>
      <section aria-labelledby="me" className="rounded-2xl bg-dark-300 p-6">
        <h1 id="me" className="font-bebas-neue text-4xl text-light-100">{ctx.fullName}</h1>
        <dl className="mt-4 grid gap-x-10 gap-y-3 text-light-100 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-sm text-light-500">Email</dt><dd className="break-all">{ctx.email}</dd></div>
          <div><dt className="text-sm text-light-500">Institution</dt><dd>{ctx.institutionName}</dd></div>
          <div><dt className="text-sm text-light-500">ID number</dt><dd>{ctx.memberNumber}</dd></div>
          <div>
            <dt className="text-sm text-light-500">Account</dt>
            <dd className="flex items-center gap-2">
              {ROLE_LABEL[ctx.role]} <Badge tone={TONE[ctx.status]}>{ctx.status.toLowerCase()}</Badge>
            </dd>
          </div>
        </dl>
      </section>

      <section className="mt-8 rounded-2xl bg-dark-300 p-6" aria-labelledby="mydata">
        <h2 id="mydata" className="text-xl font-semibold text-light-100">Your data</h2>
        <p className="mt-2 text-sm text-light-500">Download a copy of what {ctx.institutionName} holds about you, or delete your account.</p>
        <a href="/api/account/export" download className="mt-3 inline-block rounded-md border border-primary px-4 py-2 text-sm font-semibold text-primary hover:underline">Download my data (JSON)</a>
        <DeleteAccount />
      </section>

      <section className="mt-12" aria-labelledby="active">
        <h2 id="active" className="font-bebas-neue text-4xl text-light-100">
          Borrowed books <span className="text-light-500">({active.length}/{ctx.maxActiveLoans})</span>
        </h2>
        {active.length === 0 ? (
          <p className="mt-6 text-light-100">You have no books on loan. Visit the library to find one.</p>
        ) : (
          <ul className="mt-8 flex flex-wrap gap-6">{active.map((l) => <LoanCard key={l.id} loan={l} />)}</ul>
        )}
      </section>

      {history.length > 0 && (
        <section className="mt-14" aria-labelledby="history">
          <h2 id="history" className="font-bebas-neue text-4xl text-light-100">Reading history</h2>
          <ul className="mt-8 flex flex-wrap gap-6">{history.map((l) => <LoanCard key={l.id} loan={l} />)}</ul>
        </section>
      )}
    </>
  );
};
export default Page;
