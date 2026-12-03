"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { saveMarksAction } from "@/modules/academics/actions";

interface Row { membershipId: string; name: string; memberNumber: string; score: number | null }

/** One number input per person. Leave a box empty for "no mark". Out-of-range values are flagged before saving. */
export default function MarksForm({ assessmentId, max, rows }: { assessmentId: string; max: number; rows: Row[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.membershipId, r.score === null ? "" : String(r.score)])),
  );

  const invalid = (v: string) => v !== "" && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > max);
  const hasInvalid = Object.values(values).some(invalid);

  const save = () =>
    start(async () => {
      const res = await saveMarksAction({
        assessmentId,
        entries: rows.map((r) => ({ membershipId: r.membershipId, score: values[r.membershipId] ?? "" })),
      });
      if (res.success) toast({ title: "Marks saved", description: `${res.data.graded} of ${rows.length} marked.` });
      else toast({ title: "Could not save marks", description: res.error, variant: "destructive" });
      router.refresh();
    });

  if (rows.length === 0) return <p className="mt-4 text-light-100">Nobody is enrolled in this class yet.</p>;

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!hasInvalid) save(); }} aria-busy={pending}>
      <ul className="divide-y divide-dark-600 rounded-2xl bg-dark-300">
        {rows.map((r) => {
          const v = values[r.membershipId] ?? "";
          const bad = invalid(v);
          return (
            <li key={r.membershipId} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <label htmlFor={`m-${r.membershipId}`} className="min-w-0">
                <span className="block font-semibold text-white">{r.name}</span>
                <span className="block text-xs text-light-500">{r.memberNumber}</span>
              </label>
              <div className="flex items-center gap-2 text-light-100">
                <input id={`m-${r.membershipId}`} type="number" inputMode="decimal" min={0} max={max} step="0.01" value={v}
                  aria-invalid={bad} aria-describedby={bad ? `e-${r.membershipId}` : undefined}
                  onChange={(e) => setValues((x) => ({ ...x, [r.membershipId]: e.target.value }))}
                  className={`w-28 rounded-md border bg-dark-100 px-3 py-2 text-right ${bad ? "border-red-400" : "border-dark-600"}`} />
                <span aria-hidden>/ {max}</span>
              </div>
              {bad && <p id={`e-${r.membershipId}`} role="alert" className="w-full text-sm text-red-400">Enter a number from 0 to {max}.</p>}
            </li>
          );
        })}
      </ul>
      <Button type="submit" className="mt-5 bg-primary text-dark-100" disabled={pending || hasInvalid}>{pending ? "Saving…" : "Save marks"}</Button>
    </form>
  );
}
