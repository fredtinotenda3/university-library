import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { can, ROLE_LABEL, ROLES } from "@/platform/auth/permissions";
import { inTenant } from "@/modules/library/queries";
import { attendanceDaily, attendanceOverview, financeOverview, libraryOverview, peopleOverview, performanceOverview } from "@/modules/reports/service";
import { ColumnChart, Donut, HBarChart, LineChart } from "@/components/charts/Charts";
import { formatMoney } from "@/lib/money";
import { todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Reports · Admin" };

const Stat = ({ label, value, hint }: { label: string; value: string | number; hint?: string }) => (
  <li className="stat"><p className="stat-label">{label}</p><p className="stat-count mt-3">{value}</p>{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</li>
);

const Page = async () => {
  const ctx = await requirePagePermission("reports:read", "/admin");
  const today = todayIn(ctx.timezone);
  const academic = can(ctx.role, ctx.status, "academics:manage");
  const money = can(ctx.role, ctx.status, "fees:manage");
  const library = can(ctx.role, ctx.status, "books:manage");
  const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };

  const data = await inTenant(ctx, async (tx) => ({
    people: academic ? await peopleOverview(tx, ctx.institutionId) : null,
    attendance: academic ? await attendanceOverview(tx, ctx.institutionId, today, 30) : null,
    daily: academic ? await attendanceDaily(tx, ctx.institutionId, today, 30) : [],
    performance: academic ? await performanceOverview(tx, who) : null,
    finance: money ? await financeOverview(tx, ctx.institutionId, today) : [],
    library: library ? await libraryOverview(tx, ctx.institutionId, today) : null,
  }));
  const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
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
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="text-base font-semibold text-dark-400">People by role</h3>
              <div className="mt-3">
                <Donut ariaLabel="People by role" segments={ROLES.filter((r) => (data.people!.byRole[r] ?? 0) > 0).map((r) => ({ label: `${ROLE_LABEL[r]}s`, value: data.people!.byRole[r] ?? 0 }))} centre={{ top: String(ROLES.reduce((s, r) => s + (data.people!.byRole[r] ?? 0), 0)), bottom: "approved" }} />
              </div>
            </div>
            <div>
              <h3 className="text-base font-semibold text-dark-400">Places filled in each class</h3>
              <div className="mt-3">
                {data.people.perClass.filter((c) => c.capacity).length === 0 ? (
                  <p className="text-sm text-slate-500">No class has a capacity set.</p>
                ) : (
                  <HBarChart ariaLabel="Share of places filled per class" data={data.people.perClass.filter((c) => c.capacity).map((c) => ({ label: c.name, value: Math.round((c.n / c.capacity!) * 1000) / 10, note: `${c.n} / ${c.capacity}` }))} />
                )}
              </div>
            </div>
          </div>
          <div className="mt-6">
            <Table caption="Class sizes">
              <thead><tr><Th>Class</Th><Th>Students</Th></tr></thead>
              <tbody>
                {data.people.perClass.length === 0 && <EmptyRow cols={2} message="No classes yet." />}
                {data.people.perClass.map((c) => (
                  <tr key={c.classId}><Td className="font-semibold">{c.name}</Td><Td>{c.n}{c.capacity ? ` / ${c.capacity}` : " (no limit)"}</Td></tr>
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
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="text-base font-semibold text-dark-400">Daily attendance rate</h3>
              <div className="mt-3">
                {data.daily.length === 0 ? <p className="text-sm text-slate-500">No attendance was recorded in this period.</p> : (
                  <LineChart ariaLabel="Attendance rate per recorded day" points={data.daily.map((d) => ({ label: shortDate(d.date), value: d.rate }))} />
                )}
              </div>
            </div>
            <div>
              <h3 className="text-base font-semibold text-dark-400">Sessions by outcome</h3>
              <div className="mt-3">
                <Donut ariaLabel="Attendance records by outcome" segments={[
                  { label: "Present", value: data.attendance.total.PRESENT },
                  { label: "Late", value: data.attendance.total.LATE },
                  { label: "Absent", value: data.attendance.total.ABSENT },
                  { label: "Excused", value: data.attendance.total.EXCUSED },
                ]} centre={{ top: data.attendance.rate === null ? "—" : `${data.attendance.rate}%`, bottom: "attended" }} />
              </div>
            </div>
          </div>
          <h3 className="mt-8 text-base font-semibold text-dark-400">Rate by class (lowest first)</h3>
          <div className="mt-3">
            {data.attendance.byClass.length === 0 ? <p className="text-sm text-slate-500">No attendance was recorded in this period.</p> : (
              <HBarChart ariaLabel="Attendance rate per class" goodAt={90} warnAt={75} data={data.attendance.byClass.map((c) => ({ label: c.name, value: c.rate }))} />
            )}
          </div>
        </section>
      )}

      {data.performance && (
        <section aria-labelledby="perf" className="mt-6 w-full rounded-2xl bg-white p-7">
          <h2 id="perf" className="text-xl font-semibold text-dark-400">Results, {data.performance.yearName}</h2>
          <p className="mt-1 text-sm text-slate-600">Weighted average of the marks recorded so far, whether or not they are published to students. Only students with at least one mark are counted ({data.performance.students}).</p>
          {data.performance.students === 0 ? <p className="mt-4 text-sm text-slate-500">No marks have been recorded yet.</p> : (
            <div className="mt-6 grid gap-8 lg:grid-cols-2">
              <div>
                <h3 className="text-base font-semibold text-dark-400">Average per class</h3>
                <div className="mt-3"><HBarChart ariaLabel="Average result per class" goodAt={70} warnAt={50} data={data.performance.perClass.map((c) => ({ label: c.name, value: c.average, note: `${c.students} student${c.students === 1 ? "" : "s"}` }))} /></div>
              </div>
              <div>
                <h3 className="text-base font-semibold text-dark-400">Grade spread</h3>
                <div className="mt-3"><ColumnChart ariaLabel="Number of students per grade" data={data.performance.distribution.map((d) => ({ label: d.grade, value: d.n }))} /></div>
              </div>
            </div>
          )}
        </section>
      )}

      {money && (
        <section aria-labelledby="fin" className="mt-6 w-full rounded-2xl bg-white p-7">
          <h2 id="fin" className="text-xl font-semibold text-dark-400">Fees</h2>
          <p className="mt-1 text-sm text-slate-600">Each currency is shown on its own. Voided entries are not counted. <Link href="/admin/fees" className="font-semibold text-primary-admin hover:underline">Open the fees page</Link> to download spreadsheets.</p>
          {data.finance.length === 0 && <p className="mt-4 text-sm text-slate-500">No fees have been charged yet.</p>}
          {data.finance.map((f) => {
            return (
              <div key={f.currency} className="mt-6">
                <h3 className="text-lg font-semibold text-dark-400">{f.currency}</h3>
                <ul className="mt-3 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                  <Stat label="Charged" value={formatMoney(f.charged, f.currency)} />
                  <Stat label="Paid" value={formatMoney(f.paid, f.currency)} hint={f.collectionRate === null ? undefined : `${f.collectionRate}% of charged`} />
                  <Stat label="Outstanding" value={formatMoney(f.outstanding, f.currency)} hint={`${f.debtors} ${f.debtors === 1 ? "person owes" : "people owe"}`} />
                  <Stat label="Overdue" value={formatMoney(f.overdue, f.currency)} hint="Past its due date" />
                </ul>
                <div className="mt-6 grid gap-8 lg:grid-cols-2">
                  <div>
                    <h3 className="text-base font-semibold text-dark-400">Where the money stands</h3>
                    <div className="mt-3">
                      <Donut ariaLabel={`Charged ${f.currency} split into paid, not yet due and overdue`} format={(n) => formatMoney(n, f.currency)}
                        segments={[
                          { label: "Paid", value: Math.min(f.paid, f.charged) },
                          { label: "Not yet due", value: Math.max(0, f.outstanding - f.overdue) },
                          { label: "Overdue", value: f.overdue },
                        ]} centre={{ top: f.collectionRate === null ? "—" : `${f.collectionRate}%`, bottom: "collected" }} />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-dark-400">Received per month</h3>
                    <div className="mt-3"><ColumnChart ariaLabel={`Payments received per month in ${f.currency}`} format={(n) => formatMoney(Math.round(n), f.currency)} data={f.monthly.map((m) => ({ label: monthName(m.month), value: m.cents }))} /></div>
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {data.library && (
        <section aria-labelledby="lib" className="mt-6 w-full rounded-2xl bg-white p-7">
          <h2 id="lib" className="text-xl font-semibold text-dark-400">Library</h2>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="On loan now" value={data.library.active} />
            <Stat label="Overdue" value={data.library.overdue} hint="Not returned by the due date" />
          </ul>
          <div className="mt-6 grid gap-8 lg:grid-cols-2">
            <div>
              <h3 className="text-base font-semibold text-dark-400">Loans per month</h3>
              <div className="mt-3"><ColumnChart ariaLabel="Books borrowed per month" data={data.library.monthly.map((m) => ({ label: monthName(m.month), value: m.n }))} /></div>
            </div>
            <div>
              <h3 className="text-base font-semibold text-dark-400">Most borrowed, last 6 months</h3>
              <div className="mt-3">
                {data.library.top.length === 0 ? <p className="text-sm text-slate-500">No loans yet.</p> : (
                  <HBarChart ariaLabel="Most borrowed books" suffix="" max={Math.max(...data.library.top.map((b) => b.n))} data={data.library.top.map((b) => ({ label: b.title, value: b.n }))} />
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
};
export default Page;
