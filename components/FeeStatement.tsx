import { formatMoney } from "@/lib/money";
import { PAYMENT_METHOD_LABEL } from "@/lib/validations";
import { formatDate } from "@/platform/time";
import type { Statement } from "@/modules/fees/service";

/** Read-only statement for members (dark theme). Admin pages render their own with actions. */
export default function FeeStatement({ data }: { data: Statement }) {
  return (
    <div>
      <section aria-label="Balance" className="grid gap-4 sm:grid-cols-2">
        {data.balances.length === 0 && <p className="text-light-100">Nothing has been charged to you yet.</p>}
        {data.balances.map((b) => (
          <div key={b.currency} className="rounded-2xl bg-dark-300 p-5 text-light-100">
            <p className="text-sm text-light-500">{b.balance > 0 ? "You owe" : b.balance < 0 ? "In credit" : "Fully paid"} ({b.currency})</p>
            <p className="mt-1 text-3xl font-semibold text-white">{formatMoney(Math.abs(b.balance), b.currency)}</p>
            <p className="mt-2 text-sm">Charged {formatMoney(b.charged, b.currency)} · Paid {formatMoney(b.paid, b.currency)}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="charges" className="mt-8">
        <h2 id="charges" className="font-bebas-neue text-3xl text-light-100">Charges</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-dark-300 p-4 text-light-100">
          <table className="w-full min-w-[480px] text-left text-sm">
            <caption className="sr-only">Fee charges</caption>
            <thead><tr className="text-light-500"><th scope="col" className="py-2">Item</th><th scope="col">Due</th><th scope="col" className="text-right">Amount</th></tr></thead>
            <tbody>
              {data.charges.length === 0 && <tr><td colSpan={3} className="py-6 text-center text-light-500">No charges.</td></tr>}
              {data.charges.map((c) => (
                <tr key={c.id} className="border-t border-dark-100">
                  <th scope="row" className={`py-2 font-normal ${c.voided ? "line-through opacity-60" : ""}`}>{c.title}{c.voided && <span className="ml-2 text-xs no-underline">(cancelled)</span>}</th>
                  <td>{c.dueDate ? formatDate(c.dueDate) : "—"}</td>
                  <td className={`text-right ${c.voided ? "line-through opacity-60" : ""}`}>{formatMoney(c.amountCents, c.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="payments" className="mt-8">
        <h2 id="payments" className="font-bebas-neue text-3xl text-light-100">Payments</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-dark-300 p-4 text-light-100">
          <table className="w-full min-w-[480px] text-left text-sm">
            <caption className="sr-only">Payments received</caption>
            <thead><tr className="text-light-500"><th scope="col" className="py-2">Receipt</th><th scope="col">Date</th><th scope="col">Method</th><th scope="col" className="text-right">Amount</th></tr></thead>
            <tbody>
              {data.payments.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-light-500">No payments yet.</td></tr>}
              {data.payments.map((p) => (
                <tr key={p.id} className="border-t border-dark-100">
                  <th scope="row" className={`py-2 font-normal ${p.voided ? "line-through opacity-60" : ""}`}>#{p.receiptNumber}{p.voided && <span className="ml-2 text-xs">(cancelled)</span>}</th>
                  <td>{formatDate(p.receivedOn)}</td>
                  <td>{PAYMENT_METHOD_LABEL[p.method as keyof typeof PAYMENT_METHOD_LABEL] ?? p.method}</td>
                  <td className={`text-right ${p.voided ? "line-through opacity-60" : ""}`}>{formatMoney(p.amountCents, p.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
