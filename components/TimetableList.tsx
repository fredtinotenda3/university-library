import { groupByDay, type SlotView } from "@/modules/academics/timetable";

/** Weekly sessions grouped by day. Accessible list/table markup, no layout tricks. */
export default function TimetableList({ slots, showTeacher = false, empty }: { slots: SlotView[]; showTeacher?: boolean; empty: string }) {
  const days = groupByDay(slots);
  if (days.length === 0) return <p className="mt-4 text-light-100">{empty}</p>;
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      {days.map((d) => (
        <section key={d.weekday} aria-label={d.name} className="rounded-2xl bg-dark-300 p-5 text-light-100">
          <h3 className="text-lg font-semibold text-white">{d.name}</h3>
          <ul className="mt-3 divide-y divide-dark-100">
            {d.slots.map((s) => (
              <li key={s.id} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <p className="font-medium text-white">{s.className}</p>
                  <p className="text-sm text-light-500">
                    {s.subjectCode ? `${s.subjectCode} · ${s.subjectName}` : "No subject"}
                    {showTeacher && s.teacherName ? ` · ${s.teacherName}` : ""}
                    {s.room ? ` · Room ${s.room}` : ""}
                  </p>
                </div>
                <p className="whitespace-nowrap text-sm font-semibold text-white">
                  <time>{s.startTime}</time>–<time>{s.endTime}</time>
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
