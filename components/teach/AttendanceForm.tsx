"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { ATTENDANCE_STATUSES, type AttendanceStatus } from "@/lib/validations";
import { saveAttendanceAction } from "@/modules/academics/actions";

const LABEL: Record<AttendanceStatus, string> = { PRESENT: "Present", ABSENT: "Absent", LATE: "Late", EXCUSED: "Excused" };

interface Row {
  membershipId: string;
  name: string;
  memberNumber: string;
  status: AttendanceStatus | null;
  note: string | null;
}

/** Radio group per person (keyboard and screen reader friendly). Unmarked people start as Present. */
export default function AttendanceForm({ classId, date, rows }: { classId: string; date: string; rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [marks, setMarks] = useState<Record<string, { status: AttendanceStatus; note: string }>>(() =>
    Object.fromEntries(rows.map((r) => [r.membershipId, { status: r.status ?? "PRESENT", note: r.note ?? "" }])),
  );

  const setAll = (status: AttendanceStatus) =>
    setMarks((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, status }])));

  const save = () =>
    start(async () => {
      const res = await saveAttendanceAction({
        classId,
        date,
        entries: rows.map((r) => ({ membershipId: r.membershipId, status: marks[r.membershipId]!.status, note: marks[r.membershipId]!.note })),
      });
      if (res.success) toast({ title: "Attendance saved", description: `${res.data.PRESENT} present, ${res.data.ABSENT} absent, ${res.data.LATE} late, ${res.data.EXCUSED} excused.` });
      else toast({ title: "Could not save attendance", description: res.error, variant: "destructive" });
      router.refresh();
    });

  if (rows.length === 0) return <p className="mt-4 text-light-100">Nobody is enrolled in this class yet.</p>;

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} aria-busy={pending}>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-light-100">
        <span>Mark everyone:</span>
        {ATTENDANCE_STATUSES.map((s) => (
          <Button key={s} type="button" size="sm" variant="outline" className="border-light-500 text-dark-400" onClick={() => setAll(s)}>{LABEL[s]}</Button>
        ))}
      </div>
      <ul className="divide-y divide-dark-600 rounded-2xl bg-dark-300">
        {rows.map((r) => {
          const m = marks[r.membershipId]!;
          return (
            <li key={r.membershipId} className="grid gap-3 p-4 md:grid-cols-[1fr_auto_1fr] md:items-center">
              <div>
                <p className="font-semibold text-white">{r.name}</p>
                <p className="text-xs text-light-500">{r.memberNumber}{r.status ? "" : " · not marked yet"}</p>
              </div>
              <fieldset className="flex flex-wrap gap-3">
                <legend className="sr-only">Attendance for {r.name}</legend>
                {ATTENDANCE_STATUSES.map((s) => (
                  <label key={s} className="flex items-center gap-1.5 text-sm text-light-100">
                    <input type="radio" name={`s-${r.membershipId}`} value={s} checked={m.status === s}
                      onChange={() => setMarks((x) => ({ ...x, [r.membershipId]: { ...m, status: s } }))} />
                    {LABEL[s]}
                  </label>
                ))}
              </fieldset>
              <div>
                <label htmlFor={`n-${r.membershipId}`} className="sr-only">Note for {r.name}</label>
                <input id={`n-${r.membershipId}`} maxLength={255} placeholder="Note (optional)" value={m.note}
                  onChange={(e) => setMarks((x) => ({ ...x, [r.membershipId]: { ...m, note: e.target.value } }))}
                  className="w-full rounded-md border border-dark-600 bg-dark-100 px-3 py-2 text-sm text-light-100" />
              </div>
            </li>
          );
        })}
      </ul>
      <Button type="submit" className="mt-5 bg-primary text-dark-100" disabled={pending}>{pending ? "Saving…" : "Save attendance"}</Button>
    </form>
  );
}
