import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import TimetableList from "@/components/TimetableList";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { childOverview } from "@/modules/guardians/family";
import { DomainError } from "@/platform/errors";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Student overview" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("academics:read", "/");
  let data;
  try {
    data = await inTenant(ctx, (tx) => childOverview(tx, ctx.institutionId, ctx.membershipId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { child, classes, timetable, fees } = data;
  return (
    <>
      <p className="mb-4"><Link href="/family" className="text-sm font-semibold text-primary hover:underline">← My family</Link></p>
      <h1 className="font-bebas-neue text-4xl text-light-100">{child.name}</h1>
      <p className="text-sm text-light-500">ID {child.memberNumber}</p>
      <p className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
        <Link href={`/family/${child.membershipId}/report`} className="text-primary hover:underline">Report card</Link>
        <Link href={`/family/${child.membershipId}/fees`} className="text-primary hover:underline">Fee statement</Link>
      </p>

      <section aria-labelledby="fees" className="mt-8">
        <h2 id="fees" className="font-bebas-neue text-3xl text-light-100">Fees</h2>
        {fees.length === 0 ? <p className="mt-2 text-light-100">Nothing has been charged.</p> : (
          <ul className="mt-3 grid gap-4 sm:grid-cols-2">
            {fees.map((b) => (
              <li key={b.currency} className="rounded-2xl bg-dark-300 p-5 text-light-100">
                <p className="text-sm text-light-500">{b.balance > 0 ? "Owing" : b.balance < 0 ? "In credit" : "Fully paid"} ({b.currency})</p>
                <p className="text-2xl font-semibold text-white">{formatMoney(Math.abs(b.balance), b.currency)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="classes" className="mt-8">
        <h2 id="classes" className="font-bebas-neue text-3xl text-light-100">Classes and attendance</h2>
        {classes.length === 0 ? <p className="mt-2 text-light-100">Not enrolled in any class.</p> : (
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {classes.map((c) => (
              <li key={c.id} className="rounded-2xl bg-dark-300 p-5 text-light-100">
                <p className="text-lg font-semibold text-white">{c.name}</p>
                <p className="text-sm text-light-500">{c.subjectCode ? `${c.subjectCode} · ${c.subjectName}` : c.yearName}{c.teacherName ? ` · ${c.teacherName}` : ""}</p>
                <p className="mt-2 text-sm">
                  {c.attendance?.rate == null ? "No attendance recorded" : <>Attendance <span className="font-semibold text-white">{Math.round(c.attendance.rate * 100)}%</span> ({c.attendance.present + c.attendance.late} attended, {c.attendance.absent} absent{c.attendance.excused ? `, ${c.attendance.excused} excused` : ""})</>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="tt" className="mt-8">
        <h2 id="tt" className="font-bebas-neue text-3xl text-light-100">Timetable</h2>
        <TimetableList slots={timetable} showTeacher empty="No sessions are scheduled yet." />
      </section>
    </>
  );
};
export default Page;
