import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import AttendanceForm from "@/components/teach/AttendanceForm";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { classAttendanceSummary, getAttendanceSheet, TEACHER_EDIT_WINDOW_DAYS } from "@/modules/academics/attendance";
import { DomainError } from "@/platform/errors";
import { one } from "@/lib/search-params";
import { daysBetween, formatDate, todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Attendance" };
type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ params, searchParams }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("attendance:record", "/");
  const today = todayIn(ctx.timezone);
  const requested = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(one((await searchParams).date));
  const date = requested.success && requested.data <= today ? requested.data : today;

  const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };
  let data;
  try {
    data = await inTenant(ctx, async (tx) => ({
      sheet: await getAttendanceSheet(tx, who, id.data, date),
      summary: await classAttendanceSummary(tx, who, id.data),
    }));
  } catch (e) {
    if (e instanceof DomainError) {
      if (e.code === "NOT_YOUR_CLASS") redirect("/teach");
      if (e.code === "NOT_FOUND") notFound();
    }
    throw e;
  }
  const { sheet, summary } = data;
  const locked = ctx.role !== "ADMIN" && daysBetween(date, today) > TEACHER_EDIT_WINDOW_DAYS;
  const pct = (r: number | null) => (r === null ? "—" : `${Math.round(r * 100)}%`);

  return (
    <>
      <p className="mb-4"><Link href="/teach" className="text-sm font-semibold text-primary hover:underline">← My classes</Link> <Link href={`/teach/classes/${id.data}/grades`} className="ml-4 text-sm font-semibold text-primary hover:underline">Grades</Link></p>
      <h1 className="font-bebas-neue text-4xl text-light-100">{sheet.cls.name}</h1>

      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="date" className="text-sm text-light-100">Date</label>
          <input id="date" name="date" type="date" max={today} defaultValue={date} className="rounded-md border border-dark-600 bg-dark-100 px-3 py-2 text-light-100" />
        </div>
        <button type="submit" className="rounded-md bg-dark-300 px-4 py-2 text-sm font-semibold text-light-100 hover:text-white">Show</button>
        <p className="text-sm text-light-500">{formatDate(date)}</p>
      </form>

      <section className="mt-6" aria-labelledby="sheet">
        <h2 id="sheet" className="sr-only">Attendance sheet</h2>
        {locked ? (
          <p role="status" className="rounded-md bg-dark-300 p-4 text-light-100">
            This date is older than {TEACHER_EDIT_WINDOW_DAYS} days, so it is read-only. Ask an administrator to correct it.
          </p>
        ) : null}
        {!locked && <AttendanceForm key={date} classId={sheet.cls.id} date={date} rows={sheet.rows} />}
      </section>

      <section className="mt-12" aria-labelledby="summary">
        <h2 id="summary" className="font-bebas-neue text-3xl text-light-100">Overall attendance</h2>
        <div className="mt-4 overflow-x-auto rounded-2xl bg-dark-300">
          <table className="w-full min-w-[480px] text-left text-sm text-light-100">
            <caption className="sr-only">Attendance totals per student</caption>
            <thead><tr className="text-light-500">
              <th scope="col" className="p-3">Student</th><th scope="col" className="p-3">Present</th><th scope="col" className="p-3">Late</th>
              <th scope="col" className="p-3">Absent</th><th scope="col" className="p-3">Excused</th><th scope="col" className="p-3">Rate</th>
            </tr></thead>
            <tbody>
              {sheet.rows.map((r) => {
                const t = summary.get(r.membershipId);
                return (
                  <tr key={r.membershipId} className="border-t border-dark-600">
                    <th scope="row" className="p-3 font-medium text-white">{r.name}</th>
                    <td className="p-3">{t?.present ?? 0}</td><td className="p-3">{t?.late ?? 0}</td>
                    <td className="p-3">{t?.absent ?? 0}</td><td className="p-3">{t?.excused ?? 0}</td>
                    <td className="p-3 font-semibold">{pct(t?.rate ?? null)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-light-500">Rate = (present + late) ÷ (present + late + absent). Excused days are not counted against a student.</p>
      </section>
    </>
  );
};
export default Page;
