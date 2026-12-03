import type { Metadata } from "next";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import Link from "next/link";
import { myReport } from "@/modules/academics/grades";
import { getGradeScale } from "@/modules/academics/grade-scale";
import { percentLabel } from "@/modules/academics/grade-calc";
import { ASSESSMENT_KIND_LABEL } from "@/lib/validations";
import { formatDate } from "@/platform/time";

export const metadata: Metadata = { title: "My grades" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const report = await inTenant(ctx, async (tx) => myReport(tx, ctx.membershipId, (await getGradeScale(tx, ctx.institutionId)).scale));

  return (
    <section aria-labelledby="grades">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="grades" className="font-bebas-neue text-4xl text-light-100">My grades</h1>
        {report.length > 0 && <Link href="/my-report" className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-dark-100">Printable report card</Link>}
      </div>
      {report.length === 0 ? (
        <p className="mt-6 text-light-100">No results have been published for you yet.</p>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {report.map((c) => (
            <article key={c.classId} aria-labelledby={`c-${c.classId}`} className="rounded-2xl bg-dark-300 p-5 text-light-100">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id={`c-${c.classId}`} className="text-lg font-semibold text-white">{c.className}</h2>
                  <p className="text-sm text-light-500">{c.yearName}</p>
                </div>
                <p className="text-right" aria-label={`Overall ${percentLabel(c.percent)}, grade ${c.grade ?? "none"}`}>
                  <span className="block text-2xl font-semibold text-white">{c.grade ?? "—"}</span>
                  <span className="text-sm text-light-500">{percentLabel(c.percent)}</span>
                </p>
              </div>
              <table className="mt-4 w-full text-left text-sm">
                <caption className="sr-only">Published results for {c.className}</caption>
                <thead><tr className="text-light-500"><th scope="col" className="py-1">Assessment</th><th scope="col" className="py-1 text-right">Score</th></tr></thead>
                <tbody>
                  {c.items.map((i) => (
                    <tr key={i.title} className="border-t border-dark-600">
                      <th scope="row" className="py-2 font-normal">
                        {i.title}
                        <span className="block text-xs text-light-500">{ASSESSMENT_KIND_LABEL[i.kind as keyof typeof ASSESSMENT_KIND_LABEL]}{i.heldOn ? ` · ${formatDate(i.heldOn)}` : ""}</span>
                      </th>
                      <td className="py-2 text-right">{i.score === null ? "—" : `${i.score} / ${i.max}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
export default Page;
