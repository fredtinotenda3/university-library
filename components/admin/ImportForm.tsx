"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { importMembersAction, type ImportOutcome } from "@/modules/members/import-actions";

const ACTION_LABEL = { CREATE: "New account", ADD_EXISTING: "Add existing account", SKIP_EXISTING: "Already a member", ERROR: "Problem" } as const;
const TEMPLATE = "full_name,email,member_number,role\nTendai Moyo,tendai@example.com,S1001,MEMBER\nRudo Chari,rudo@example.com,T2001,TEACHER\n";

export default function ImportForm() {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (commit: boolean) => {
    setError(null);
    start(async () => {
      const res = await importMembersAction({ csv, commit });
      if (!res.success) {
        setError(res.error);
        if (commit) toast({ title: "Nothing was imported", description: res.error, variant: "destructive" });
        return;
      }
      setOutcome(res.data);
      if (res.data.committed) {
        toast({ title: "Import complete" });
        setCsv("");
        router.refresh();
      }
    });
  };

  const checked = outcome && !outcome.committed ? outcome : null;
  const canImport = !!checked && checked.plan.counts.ERROR === 0 && checked.plan.counts.CREATE + checked.plan.counts.ADD_EXISTING > 0;

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor="csv-file" className="text-sm font-medium text-dark-500">CSV file</label>
        <input
          id="csv-file"
          type="file"
          accept=".csv,text/csv"
          className="text-sm"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.size > 200_000) return setError("The file is too large. Split it into smaller files.");
            setCsv(await file.text());
            setOutcome(null);
            setError(null);
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="csv-text" className="text-sm font-medium text-dark-500">Or paste the rows</label>
        <textarea
          id="csv-text"
          rows={8}
          value={csv}
          maxLength={200_000}
          onChange={(e) => {
            setCsv(e.target.value);
            setOutcome(null);
          }}
          className="book-form_input w-full rounded-md px-4 py-2 font-mono text-sm"
          aria-describedby="csv-hint"
        />
        <p id="csv-hint" className="text-xs text-slate-500">
          Columns: full_name, email, member_number, and optionally role (MEMBER or TEACHER). Up to 500 people.{" "}
          <a className="font-semibold text-primary-admin underline" download="members-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}>Download a template</a>
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}

      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => run(false)} disabled={pending || csv.trim() === ""} className="bg-primary-admin text-white">{pending ? "Working…" : "Check file"}</Button>
        <Button type="button" onClick={() => run(true)} disabled={pending || !canImport} className="bg-primary-admin text-white" aria-describedby="import-note">Import</Button>
      </div>
      <p id="import-note" className="text-xs text-slate-500">Import is enabled once the file has been checked with no problems. It is all or nothing.</p>

      {checked && (
        <section aria-labelledby="check-result" role="status">
          <h3 id="check-result" className="text-base font-semibold text-dark-400">
            {checked.plan.counts.CREATE} new, {checked.plan.counts.ADD_EXISTING} existing to add, {checked.plan.counts.SKIP_EXISTING} already members, {checked.plan.counts.ERROR} with problems
          </h3>
          <div className="mt-3 w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Rows in the file">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <caption className="sr-only">Checked rows</caption>
              <thead><tr className="bg-light-300 text-xs uppercase text-dark-200"><th scope="col" className="px-3 py-2">Line</th><th scope="col" className="px-3 py-2">Name</th><th scope="col" className="px-3 py-2">Email</th><th scope="col" className="px-3 py-2">ID</th><th scope="col" className="px-3 py-2">Result</th></tr></thead>
              <tbody>
                {checked.plan.rows.map((r) => (
                  <tr key={r.line} className="border-b border-light-400">
                    <td className="px-3 py-2">{r.line}</td>
                    <td className="px-3 py-2">{r.fullName}</td>
                    <td className="px-3 py-2">{r.email}</td>
                    <td className="px-3 py-2">{r.memberNumber}</td>
                    <td className={`px-3 py-2 ${r.action === "ERROR" ? "font-semibold text-red-800" : ""}`}>{ACTION_LABEL[r.action]}{r.problems.length > 0 && `: ${r.problems.join("; ")}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {outcome?.committed && (
        <p role="status" className="rounded-md border border-green-700 p-3 text-sm text-dark-400">
          Imported {outcome.created} new account(s) and added {outcome.added} existing account(s); {outcome.skipped} were already members. {outcome.emailsQueued} e-mail(s) queued.
          {outcome.emailNote && <> {outcome.emailNote}</>}
        </p>
      )}
    </div>
  );
}
