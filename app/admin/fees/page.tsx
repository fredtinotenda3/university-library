import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listClasses, listPeople } from "@/modules/academics/service";
import { outstanding } from "@/modules/fees/service";
import { billClassAction, sendFeeRemindersAction } from "@/modules/fees/actions";
import { planReminders, REMINDER_COOLDOWN_DAYS } from "@/modules/fees/reminders";
import { mailConfigured } from "@/platform/notifications/status";
import { todayIn } from "@/platform/time";
import { formatMoney, CURRENCY_LABEL } from "@/lib/money";
import { one } from "@/lib/search-params";

export const metadata: Metadata = { title: "Fees · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const q = (one((await searchParams).q) ?? "").trim().toLowerCase().slice(0, 80);
  const ctx = await requirePagePermission("fees:manage", "/admin");
  const today = todayIn(ctx.timezone);
  const { owing, classList, people, all, late } = await inTenant(ctx, async (tx) => ({
    owing: await outstanding(tx, ctx.institutionId),
    all: await planReminders(tx, ctx.institutionId, today, new Date(), { overdueOnly: false }),
    late: await planReminders(tx, ctx.institutionId, today, new Date(), { overdueOnly: true }),
    classList: await listClasses(tx, {}),
    people: await listPeople(tx),
  }));
  const matches = q ? people.filter((p) => p.name.toLowerCase().includes(q) || p.memberNumber.toLowerCase().includes(q)).slice(0, 20) : [];

  return (
    <>
      <Header title="Fees" subtitle="Charge fees, record payments and see who owes" />

      <section aria-labelledby="find" className="w-full rounded-2xl bg-white p-7">
        <h2 id="find" className="text-xl font-semibold text-dark-400">Find a person</h2>
        <form method="get" role="search" className="mt-3 flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="q" className="text-sm font-medium text-dark-500">Name or ID number</label>
            <input id="q" name="q" defaultValue={q} maxLength={80} className="book-form_input rounded-md px-4" />
          </div>
          <button type="submit" className="rounded-md bg-primary-admin px-4 py-2 text-sm font-semibold text-white">Search</button>
        </form>
        {q && (
          <ul className="mt-3 divide-y divide-light-400" aria-label="Search results">
            {matches.length === 0 && <li className="py-2 text-sm text-slate-500">Nobody matches.</li>}
            {matches.map((p) => (
              <li key={p.membershipId} className="py-2"><Link href={`/admin/fees/${p.membershipId}`} className="font-semibold text-primary-admin hover:underline">{p.name}</Link> <span className="text-sm text-slate-500">({p.memberNumber})</span></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="owing" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="owing" className="text-xl font-semibold text-dark-400">Outstanding balances</h2>
        <div className="mt-4">
          <Table caption="People who owe money">
            <thead><tr><Th>Name</Th><Th>ID number</Th><Th>Owes</Th><Th><span className="sr-only">Statement</span></Th></tr></thead>
            <tbody>
              {owing.length === 0 && <EmptyRow cols={4} message="Nobody owes anything." />}
              {owing.map((r) => (
                <tr key={`${r.membershipId}-${r.currency}`}>
                  <Td className="font-semibold">{r.name}</Td>
                  <Td>{r.memberNumber}</Td>
                  <Td>{formatMoney(r.balance, r.currency)}</Td>
                  <Td><Link href={`/admin/fees/${r.membershipId}`} className="text-sm font-semibold text-primary-admin hover:underline" aria-label={`Open statement for ${r.name}`}>Statement</Link></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </section>

      <section aria-labelledby="remind" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="remind" className="text-xl font-semibold text-dark-400">E-mail reminders</h2>
        <p className="mt-1 text-sm text-slate-600">
          Sends one e-mail per person who owes (to them and to their linked parents). Nobody is reminded twice within {REMINDER_COOLDOWN_DAYS} days. Right now:
          {" "}<strong>{all.people.length}</strong> {all.people.length === 1 ? "person" : "people"} can be reminded, <strong>{late.people.length}</strong> of them overdue
          {all.recentlyReminded > 0 && <>; {all.recentlyReminded} were reminded recently</>}
          {all.unreachable > 0 && <>; {all.unreachable} have no e-mail address</>}.
        </p>
        {!mailConfigured() && <p role="alert" className="mt-2 text-sm font-semibold text-red-800">E-mail is not set up on this site, so reminders cannot be sent.</p>}
        <div className="mt-3 flex flex-wrap gap-3">
          <ActionButton action={sendFeeRemindersAction} values={{ overdueOnly: true }} label={`Remind overdue (${late.people.length})`} ariaLabel="E-mail a reminder to everyone whose fees are overdue" confirm={`E-mail ${late.people.length} overdue ${late.people.length === 1 ? "person" : "people"} (and their parents)?`} successMessage="Reminders sent" />
          <ActionButton action={sendFeeRemindersAction} values={{ overdueOnly: false }} label={`Remind everyone who owes (${all.people.length})`} ariaLabel="E-mail a reminder to everyone who owes" confirm={`E-mail ${all.people.length} ${all.people.length === 1 ? "person" : "people"} (and their parents)?`} successMessage="Reminders sent" />
        </div>
      </section>

      <section aria-labelledby="export" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="export" className="text-xl font-semibold text-dark-400">Download for your accountant</h2>
        <p className="mt-1 text-sm text-slate-600">A spreadsheet (CSV) file. Voided entries are marked, never hidden. Dates apply to payments and charges.</p>
        <form method="get" action="/admin/fees/export" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor="x-kind" className="text-sm font-medium text-dark-500">What to download</label>
            <select id="x-kind" name="kind" defaultValue="balances" className={selectClass}>
              <option value="balances">Balances (who owes what)</option>
              <option value="payments">Payments received</option>
              <option value="charges">Fees charged</option>
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="x-from" className="text-sm font-medium text-dark-500">From (optional)</label>
            <input id="x-from" name="from" type="date" className="book-form_input rounded-md px-4" />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="x-to" className="text-sm font-medium text-dark-500">To (optional)</label>
            <input id="x-to" name="to" type="date" className="book-form_input rounded-md px-4" />
          </div>
          <button type="submit" className="rounded-md bg-primary-admin px-4 py-2 text-sm font-semibold text-white">Download CSV</button>
        </form>
      </section>

      <section aria-labelledby="bill" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="bill" className="text-xl font-semibold text-dark-400">Charge a whole class</h2>
        <p className="mt-1 text-sm text-slate-600">Every actively enrolled student is charged once. Running it again only charges students who have not been charged this item yet.</p>
        <ActionForm action={billClassAction} submitLabel="Charge class" successMessage="Class charged" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Class" name="classId" required>
            <select id="f-classId" name="classId" required defaultValue="" className={selectClass}>
              <option value="" disabled>Choose a class</option>
              {classList.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.yearName})</option>)}
            </select>
          </Field>
          <Field label="What for" name="title" required hint="For example Term 1 tuition" />
          <Field label="Currency" name="currency" required>
            <select id="f-currency" name="currency" required defaultValue="USD" className={selectClass}>
              {Object.entries(CURRENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Amount each" name="amount" required hint="For example 150.00" />
          <Field label="Due date" name="dueDate" type="date" />
        </ActionForm>
      </section>
    </>
  );
};
export default Page;
