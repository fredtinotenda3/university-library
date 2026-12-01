import type { Metadata } from "next";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { myClasses } from "@/modules/academics/service";
import { myAttendance } from "@/modules/academics/attendance";

export const metadata: Metadata = { title: "My classes" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const { studying, teaching, attendance } = await inTenant(ctx, async (tx) => ({
    ...(await myClasses(tx, ctx.membershipId)),
    attendance: await myAttendance(tx, ctx.membershipId),
  }));

  const label = (c: { subjectCode: string | null; subjectName: string | null }) =>
    c.subjectCode ? `${c.subjectCode} · ${c.subjectName}` : null;

  return (
    <>
      <section aria-labelledby="studying">
        <h1 id="studying" className="font-bebas-neue text-4xl text-light-100">My classes</h1>
        {studying.length === 0 ? (
          <p className="mt-6 text-light-100">You are not enrolled in any class yet.</p>
        ) : (
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {studying.map((c) => (
              <li key={c.id} className="rounded-2xl bg-dark-300 p-5 text-light-100">
                <p className="text-lg font-semibold text-white">{c.name}</p>
                <p className="text-sm text-light-500">{c.yearName}</p>
                {label(c) && <p className="mt-2 text-sm">{label(c)}</p>}
                <p className="mt-1 text-sm">Teacher: {c.teacherName ?? "not assigned yet"}</p>
                {(() => {
                  const a = attendance.get(c.id);
                  return a?.rate == null ? null : (
                    <p className="mt-1 text-sm">Attendance: <span className="font-semibold text-white">{Math.round(a.rate * 100)}%</span> ({a.present + a.late} attended, {a.absent} absent{a.excused ? `, ${a.excused} excused` : ""})</p>
                  );
                })()}
              </li>
            ))}
          </ul>
        )}
      </section>

      {teaching.length > 0 && (
        <section aria-labelledby="teaching" className="mt-12">
          <h2 id="teaching" className="font-bebas-neue text-4xl text-light-100">Classes I teach</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {teaching.map((c) => (
              <li key={c.id} className="rounded-2xl bg-dark-300 p-5 text-light-100">
                <p className="text-lg font-semibold text-white">{c.name}</p>
                <p className="text-sm text-light-500">{c.yearName}</p>
                {label(c) && <p className="mt-2 text-sm">{label(c)}</p>}
                <p className="mt-1 text-sm">{c.enrolled} enrolled</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
};
export default Page;
