import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import Header from "@/components/admin/Header";
import ActionForm, { Field, selectClass } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { statement } from "@/modules/fees/service";
import { chargeAction, recordPaymentAction, voidChargeAction, voidPaymentAction } from "@/modules/fees/actions";
import { CURRENCY_LABEL, formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABEL } from "@/lib/validations";
import { DomainError } from "@/platform/errors";
import { formatDate, todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Statement · Admin" };
type Props = { params: Promise<{ membershipId: string }> };

const VoidForm = ({ action, id, label }: { action: typeof voidChargeAction; id: string; label: string }) => (
  <details>
    <summary className="cursor-pointer text-sm font-semibold text-red-700">Void</summary>
    <ActionForm action={action} extra={{ id }} submitLabel="Confirm void" successMessage="Voided" className="mt-2 grid gap-2">
      <Field id={`reason-${id}`} label={`Reason for voiding ${label}`} name="reason" required />
    </ActionForm>
  </details>
);

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).membershipId);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("fees:manage", "/admin");
  let data;
  try {
    data = await inTenant(ctx, (tx) => statement(tx, ctx.institutionId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const today = todayIn(ctx.timezone);
  const currencyField = (
    <Field label="Currency" name="currency" required>
      <select id="f-currency" name="currency" required defaultValue="USD" className={selectClass}>
        {Object.entries(CURRENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </Field>
  );

  return (
    <>
      <Header title={data.member.name} subtitle={`Fee statement · ID ${data.member.memberNumber}`} />
      <p className="mb-4"><Link href="/admin/fees" className="text-sm font-semibold text-primary-admin hover:underline">← All fees</Link></p>

      <section aria-label="Balances" className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.balances.length === 0 && <p className="rounded-2xl bg-white p-5 text-slate-600">Nothing has been charged yet.</p>}
        {data.balances.map((b) => (
          <div key={b.currency} className="rounded-2xl bg-white p-5">
            <p className="text-sm text-slate-500">{b.balance > 0 ? "Owes" : b.balance < 0 ? "In credit" : "Fully paid"} ({b.currency})</p>
            <p className="text-2xl font-semibold text-dark-400">{formatMoney(Math.abs(b.balance), b.currency)}</p>
            <p className="text-sm text-slate-600">Charged {formatMoney(b.charged, b.currency)} · Paid {formatMoney(b.paid, b.currency)}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="charges" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="charges" className="text-xl font-semibold text-dark-400">Charges</h2>
        <div className="mt-4">
          <Table caption="Charges">
            <thead><tr><Th>Item</Th><Th>Due</Th><Th>Amount</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {data.charges.length === 0 && <EmptyRow cols={4} message="No charges." />}
              {data.charges.map((c) => (
                <tr key={c.id}>
                  <Td className={c.voided ? "line-through opacity-60" : "font-semibold"}>{c.title}</Td>
                  <Td>{c.dueDate ? formatDate(c.dueDate) : "—"}</Td>
                  <Td className={c.voided ? "line-through opacity-60" : ""}>{formatMoney(c.amountCents, c.currency)}</Td>
                  <Td>{c.voided ? <span className="text-sm text-slate-500">Voided: {c.voidReason}</span> : <VoidForm action={voidChargeAction} id={c.id} label={c.title} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <h3 className="mt-8 text-base font-semibold text-dark-400">Add a charge</h3>
        <ActionForm action={chargeAction} extra={{ membershipId: id.data }} submitLabel="Add charge" successMessage="Charge added" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="What for" name="title" required />
          {currencyField}
          <Field label="Amount" name="amount" required hint="For example 25.00" />
          <Field label="Due date" name="dueDate" type="date" />
        </ActionForm>
      </section>

      <section aria-labelledby="payments" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="payments" className="text-xl font-semibold text-dark-400">Payments</h2>
        <div className="mt-4">
          <Table caption="Payments">
            <thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Method</Th><Th>Amount</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {data.payments.length === 0 && <EmptyRow cols={5} message="No payments." />}
              {data.payments.map((p) => (
                <tr key={p.id}>
                  <Td className={p.voided ? "line-through opacity-60" : "font-semibold"}><Link href={`/admin/fees/receipts/${p.id}`} className="text-primary-admin hover:underline">#{p.receiptNumber}</Link></Td>
                  <Td>{formatDate(p.receivedOn)}</Td>
                  <Td>{PAYMENT_METHOD_LABEL[p.method as keyof typeof PAYMENT_METHOD_LABEL] ?? p.method}{p.reference ? ` · ${p.reference}` : ""}</Td>
                  <Td className={p.voided ? "line-through opacity-60" : ""}>{formatMoney(p.amountCents, p.currency)}</Td>
                  <Td>{p.voided ? <span className="text-sm text-slate-500">Voided: {p.voidReason}</span> : <VoidForm action={voidPaymentAction} id={p.id} label={`receipt ${p.receiptNumber}`} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <h3 className="mt-8 text-base font-semibold text-dark-400">Record a payment</h3>
        <ActionForm action={recordPaymentAction} extra={{ membershipId: id.data }} submitLabel="Record payment" successMessage="Payment recorded" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {currencyField}
          <Field label="Amount" name="amount" required hint="For example 50.00" />
          <Field label="Method" name="method" required>
            <select id="f-method" name="method" required defaultValue="CASH" className={selectClass}>
              {Object.entries(PAYMENT_METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Date received" name="receivedOn" type="date" required defaultValue={today} />
          <Field label="Reference" name="reference" hint="Optional: transfer or EcoCash reference" />
        </ActionForm>
      </section>
    </>
  );
};
export default Page;
