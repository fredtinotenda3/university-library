import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { can, ROLE_LABEL, ROLES } from "@/platform/auth/permissions";
import { inTenant } from "@/modules/library/queries";
import { attendanceOverview, financeOverview, peopleOverview } from "@/modules/reports/service";
import { formatMoney } from "@/lib/money";
import { todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Reports · Admin" };

const Bar = ({ pct, label }: { pct: number; label: string }) => (
  <div className="h-2.5 w-full rounded-full bg-light-400" role="img" aria-label={label}>
    <div className="h-2.5 rounded-full bg-primary-admin" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);
const Stat = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <li className="stat"><p className="stat-label">{label}</p><p className="stat-count mt-3">{value}</p>{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</li>
);

const Page = async () => {
  const ctx = await requirePagePermission("reports:read", "/admin");
  const today = todayIn(ctx.timezone);
  const academic = can(ctx.role, ctx.status, "academics:manage");
  const money = can(ctx.role, ctx.status, "fees:manage");

  const data = await inTenant(ctx, async (tx) => ({
    people: academic ? await peopleOverview(tx, ctx.institutionId) : null,
    attendance: academic ? await attendanceOverview(tx, ctx.institutionId, today, 30) : null,
    finance: money ? await financeOverview(tx, ctx.institutionId, today) : [],
  }));
  const monthName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

  return (
    <>
      <Header title="Reports" subtitle={`${ctx.institutionName}: figures as of ${today}`} />

      {data.people && (
        <section aria-labelledby="people" className="w-full rounded-2xl bg-white p-7">
          <h2 id="people" className="text-xl font-semibold text-dark-400">People and classes</h2>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {ROLES.filter((r) => (data.people!.byRole[r] ?? 0) > 0).map((r) => <Stat key={r} label={`${ROLE_LABEL[r]}s`} value={data.people!.byRole[r] ?? 0} />)}
            <Stat label="Awaiting approval" value={data.people.pending} />
            <Stat label="Not in any class" value={data.people.unplaced} hint="Approved members with no active enrolment" />
          </ul>
          <div className="mt-6">
            <Table caption="Class sizes">
              <thead><tr><Th>Class</Th><Th>Students</Th><Th>Filled</Th></tr></thead>
              <tbody>
                {data.people.perClass.length === 0 && <EmptyRow cols={3} message="No classes yet." />}
                {data.people.perClass.map((c) => (
                  <tr key={c.classId}>
                    <Td className="font-semibold">{c.name}</Td>
                    <Td>{c.n}{c.capacity ? ` / ${c.capacity}` : ""}</Td>
                    <Td className="w-1/3">{c.capacity ? <Bar pct={(c.n / c.capacity) * 100} label={`${c.n} of ${c.capacity} places filled`} /> : <span className="text-slate-500">No limit set</span>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </section>
      )}

      {data.attendance && (
        <section aria-labelledby="att" className="mt-6 w-full rounded-2xl bg-white p-7">
          <h2 id="att" className="text-xl font-semibold text-dark-400">Attendance, last {data.attendance.days} days</h2>
          <p className="mt-1 text-sm text-slate-600">Attended = present or late, out of sessions that were not excused. Lowest first.</p>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Overall" value={data.attendance.rate === null ? "No data" : `${data.attendance.rate}%`} />
            <Stat label="Present" value={data.attendance.total.PRESENT} />
            <Stat label="Late" value={data.attendance.total.LATE} />
            <Stat label="Absent" value={data.attendance.total.ABSENT} hint={`${data.attendance.total.EXCUSED} excused`} />
          </ul>
          <div className="mt-6">
            <Table caption="Attendance by class">
              <thead><tr><Th>Class</Th><Th>Rate</Th><Th><span className="sr-only">Chart</span></Th></tr></thead>
              <tbody>
                {data.attendance.byClass.length === 0 && <EmptyRow cols={3} message="No attendance was recorded in this period." />}
                {data.attendance.byClass.map((c) => (
                  <tr key={c.name}>
                    <Td className="font-semibold">{c.name}</Td>
                    <Td>{c.rate === null ? "—" : `${c.rate}%`}</Td>
                    <Td className="w-1/2">{c.rate !== null && <Bar pct={c.rate} label={`${c.rate}% attended`} />}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </section>
      )}

      {money && (
        <section aria-labelledby="fin" className="mt-6 w-full rounded-2xl bg-white p-7">
          <h2 id="fin" className="text-xl font-semibold text-dark-400">Fees</h2>
          <p className="mt-1 text-sm text-slate-600">Each currency is shown on its own. Voided entries are not counted. <Link href="/admin/fees" className="font-semibold text-primary-admin hover:underline">Open the fees page</Link> to download spreadsheets.</p>
          {data.finance.length === 0 && <p className="mt-4 text-sm text-slate-500">No fees have been charged yet.</p>}
          {data.finance.map((f) => {
            const max = Math.max(1, ...f.monthly.map((m) => m.cents));
            return (
              <div key={f.currency} className="mt-6">
                <h3 className="text-lg font-semibold text-dark-400">{f.currency}</h3>
                <ul className="mt-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                  <Stat label="Charged" value={formatMoney(f.charged, f.currency)} />
                  <Stat label="Paid" value={formatMoney(f.paid, f.currency)} hint={f.collectionRate === null ? undefined : `${f.collectionRate}% of charged`} />
                  <Stat label="Outstanding" value={formatMoney(f.outstanding, f.currency)} hint={`${f.debtors} ${f.debtors === 1 ? "person owes" : "people owe"}`} />
                  <Stat label="Overdue" value={formatMoney(f.overdue, f.currency)} hint="Past its due date" />
                </ul>
                <div className="mt-4">
                  <Table caption={`Payments received per month in ${f.currency}`}>
                    <thead><tr><Th>Month</Th><Th>Received</Th><Th><span className="sr-only">Chart</span></Th></tr></thead>
                    <tbody>
                      {f.monthly.map((m) => (
                        <tr key={m.month}><Td>{monthName(m.month)}</Td><Td>{formatMoney(m.cents, f.currency)}</Td><Td className="w-1/2"><Bar pct={(m.cents / max) * 100} label={`${formatMoney(m.cents, f.currency)} received`} /></Td></tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
};
export default Page;
