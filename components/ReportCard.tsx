import { ASSESSMENT_KIND_LABEL } from "@/lib/validations";
import { percentLabel } from "@/modules/academics/grade-calc";
import type { ReportCardData } from "@/modules/academics/report-card";
import { formatDate } from "@/platform/time";

const attendanceText = (a: ReportCardData["classes"][number]["attendance"]) =>
  !a || a.rate === null
    ? "No attendance recorded"
    : `${Math.round(a.rate * 100)}% (${a.present + a.late} attended, ${a.absent} absent${a.excused ? `, ${a.excused} excused` : ""})`;

/** Light, print-friendly report card. Shows published results only. */
export default function ReportCard({ data, generatedOn }: { data: ReportCardData; generatedOn: string }) {
  const years = [...new Set(data.classes.map((c) => c.yearName))];
  const scale = [...data.scale].sort((a, b) => b.min - a.min);

  return (
    <article aria-labelledby="rc-title" className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-8 text-dark-400 shadow-sm print:rounded-none print:p-0 print:shadow-none">
      <header className="border-b border-light-400 pb-4">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{data.institutionName}</p>
        <h1 id="rc-title" className="mt-1 text-2xl font-semibold">Report card</h1>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-slate-500">Student</dt><dd className="font-semibold">{data.student.name}</dd>
          <dt className="text-slate-500">ID number</dt><dd>{data.student.memberNumber}</dd>
          <dt className="text-slate-500">Issued</dt><dd>{formatDate(generatedOn)}</dd>
        </dl>
      </header>

      {data.classes.length === 0 ? (
        <p className="py-8 text-slate-600">No results have been published yet.</p>
      ) : (
        years.map((year) => (
          <section key={year} aria-label={`Academic year ${year}`} className="mt-6">
            <h2 className="text-lg font-semibold">Academic year {year}</h2>
            {data.classes.filter((c) => c.yearName === year).map((c) => (
              <div key={c.classId} className="mt-4 break-inside-avoid rounded-lg border border-light-400 p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-semibold">{c.className}</h3>
                    <p className="text-sm text-slate-600">
                      {c.subjectCode ? `${c.subjectCode} · ${c.subjectName}` : "No subject"}
                      {c.teacherName ? ` · Teacher: ${c.teacherName}` : ""}
                    </p>
                  </div>
                  <p className="text-right" aria-label={`Overall ${percentLabel(c.percent)}, grade ${c.grade ?? "none"}`}>
                    <span className="block text-2xl font-semibold">{c.grade ?? "—"}</span>
                    <span className="text-sm text-slate-600">{percentLabel(c.percent)}</span>
                  </p>
                </div>
                <table className="mt-3 w-full text-left text-sm">
                  <caption className="sr-only">Published results for {c.className}</caption>
                  <thead><tr className="text-slate-500"><th scope="col" className="py-1">Assessment</th><th scope="col" className="py-1">Weight</th><th scope="col" className="py-1 text-right">Score</th></tr></thead>
                  <tbody>
                    {c.items.map((i) => (
                      <tr key={i.title} className="border-t border-light-400">
                        <th scope="row" className="py-1.5 font-normal">{i.title} <span className="text-xs text-slate-500">({ASSESSMENT_KIND_LABEL[i.kind as keyof typeof ASSESSMENT_KIND_LABEL]})</span></th>
                        <td className="py-1.5">{i.weight}</td>
                        <td className="py-1.5 text-right">{i.score === null ? "—" : `${i.score} / ${i.max}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-sm"><span className="text-slate-500">Attendance: </span>{attendanceText(c.attendance)}</p>
              </div>
            ))}
          </section>
        ))
      )}

      <footer className="mt-8 border-t border-light-400 pt-3 text-xs text-slate-600">
        <p>Grade scale: {scale.map((b) => `${b.grade} from ${b.min}%`).join(" · ")}.</p>
        <p className="mt-1">Overall is the weighted average of the published assessments. Only published results appear on this report.</p>
      </footer>
    </article>
  );
}
