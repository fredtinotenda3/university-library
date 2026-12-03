import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/components/PrintButton";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { getReceipt } from "@/modules/fees/service";
import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABEL } from "@/lib/validations";
import { DomainError } from "@/platform/errors";
import { formatDate } from "@/platform/time";

export const metadata: Metadata = { title: "Receipt · Admin" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("fees:manage", "/admin");
  let r;
  try {
    r = await inTenant(ctx, (tx) => getReceipt(tx, ctx.institutionId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href={`/admin/fees/${r.membershipId}`} className="text-sm font-semibold text-primary-admin hover:underline">← Statement</Link>
        <PrintButton className="rounded-md bg-primary-admin px-4 py-2 text-sm font-semibold text-white print:hidden" />
      </div>
      <article aria-labelledby="rc" className="mx-auto w-full max-w-xl rounded-2xl bg-white p-8 text-dark-400 shadow-sm print:rounded-none print:p-0 print:shadow-none">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{r.institutionName}</p>
        <h1 id="rc" className="mt-1 text-2xl font-semibold">Receipt #{r.receiptNumber}</h1>
        {r.voidedAt && <p role="status" className="mt-2 rounded-md border border-red-300 p-2 text-sm font-semibold text-red-800">VOID: {r.voidReason}</p>}
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-slate-500">Received from</dt><dd className="font-semibold">{r.member.name} ({r.member.memberNumber})</dd>
          <dt className="text-slate-500">Date</dt><dd>{formatDate(r.receivedOn)}</dd>
          <dt className="text-slate-500">Method</dt><dd>{PAYMENT_METHOD_LABEL[r.method as keyof typeof PAYMENT_METHOD_LABEL] ?? r.method}</dd>
          {r.reference && (<><dt className="text-slate-500">Reference</dt><dd>{r.reference}</dd></>)}
          <dt className="text-slate-500">Amount</dt><dd className="text-lg font-semibold">{formatMoney(r.amountCents, r.currency)}</dd>
          <dt className="text-slate-500">{r.balance > 0 ? "Balance owing" : r.balance < 0 ? "Credit balance" : "Balance"}</dt><dd>{formatMoney(Math.abs(r.balance), r.currency)}</dd>
        </dl>
        <p className="mt-6 text-xs text-slate-500">Balance is as at the time this receipt is printed.</p>
      </article>
    </>
  );
};
export default Page;
