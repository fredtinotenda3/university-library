import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { deleteAssessmentAction, updateAssessmentAction } from "@/modules/manage/actions";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { classGradebook } from "@/modules/academics/grades";
import { percentLabel } from "@/modules/academics/grade-calc";
import { loadClassFor } from "@/modules/academics/attendance";
import { createAssessmentAction } from "@/modules/academics/actions";
import { DomainError } from "@/platform/errors";
import { ASSESSMENT_KINDS, ASSESSMENT_KIND_LABEL } from "@/lib/validations";

export const metadata: Metadata = { title: "Grades" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("grades:record", "/");
  const who = { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role };

  let data;
  try {
    data = await inTenant(ctx, async (tx) => ({
      cls: await loadClassFor(tx, who, id.data),
      book: await classGradebook(tx, who, id.data),
    }));
  } catch (e) {
    if (e instanceof DomainError) {
      if (e.code === "NOT_YOUR_CLASS") redirect("/teach");
      if (e.code === "NOT_FOUND") notFound();
    }
    throw e;
  }
  const { cls, book } = data;

  return (
    <>
      <p className="mb-4 flex gap-4 text-sm font-semibold text-primary">
        <Link href="/teach" className="hover:underline">← My classes</Link>
        <Link href={`/teach/classes/${cls.id}`} className="hover:underline">Attendance</Link>
      </p>
      <h1 className="font-bebas-neue text-4xl text-light-100">{cls.name}: grades</h1>

      <section className="mt-6" aria-labelledby="assessments">
        <h2 id="assessments" className="font-bebas-neue text-3xl text-light-100">Assessments</h2>
        {book.assessments.length === 0 ? (
          <p className="mt-3 text-light-100">No assessments yet. Create the first one below.</p>
        ) : (
          <ul className="mt-3 divide-y divide-dark-600 rounded-2xl bg-dark-300">
            {book.assessments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-light-100">
                <div>
                  <p className="font-semibold text-white">{a.title}</p>
                  <p className="text-xs text-light-500">
                    {ASSESSMENT_KIND_LABEL[a.kind]} · out of {a.maxScore} · weight {a.weight} · {a.marked} marked
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={a.isPublished ? "green" : "amber"}>{a.isPublished ? "published" : "hidden from students"}</Badge>
                  <Link href={`/teach/assessments/${a.id}`} className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-dark-100">Enter marks</Link>
                  <Disclosure label="Edit" tone="dark">
                    <ActionForm action={updateAssessmentAction} tone="dark" extra={{ id: a.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Assessment saved" className="grid gap-3 sm:grid-cols-2">
                      <Field label="Title" name="title" id={`a-title-${a.id}`} defaultValue={a.title} required />
                      <Field label="Type" name="kind" id={`a-kind-${a.id}`}>
                        <select id={`a-kind-${a.id}`} name="kind" defaultValue={a.kind} className={selectClass}>
                          {ASSESSMENT_KINDS.map((k) => <option key={k} value={k}>{ASSESSMENT_KIND_LABEL[k]}</option>)}
                        </select>
                      </Field>
                      <Field label="Maximum score" name="maxScore" id={`a-max-${a.id}`} type="number" defaultValue={a.maxScore} required />
                      <Field label="Weight" name="weight" id={`a-weight-${a.id}`} type="number" defaultValue={a.weight} required />
                      <Field label="Date held" name="heldOn" id={`a-held-${a.id}`} type="date" defaultValue={a.heldOn} />
                    </ActionForm>
                  </Disclosure>
                  <ActionButton action={deleteAssessmentAction} values={{ id: a.id }} label="Delete" ariaLabel={`Delete assessment ${a.title}`} confirm={`Delete ${a.title}? This only works if no marks are recorded.`} successMessage="Assessment deleted" />
                </div>
              </li>
            ))}
          </ul>
        )}

        <h3 className="mt-8 font-bebas-neue text-2xl text-light-100">New assessment</h3>
        <ActionForm action={createAssessmentAction} extra={{ classId: cls.id }} tone="dark" submitLabel="Create assessment" successMessage="Assessment created" className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Title" name="title" required hint="For example Term 1 Test" />
          <Field label="Type" name="kind" required>
            <select id="f-kind" name="kind" defaultValue="TEST" className={selectClass}>
              {ASSESSMENT_KINDS.map((k) => <option key={k} value={k}>{ASSESSMENT_KIND_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Maximum score" name="maxScore" type="number" required hint="For example 100" />
          <Field label="Weight" name="weight" type="number" required defaultValue={100} hint="Counts towards the class result in proportion to its weight" />
          <Field label="Date held (optional)" name="heldOn" type="date" />
        </ActionForm>
      </section>

      <section className="mt-12" aria-labelledby="book">
        <h2 id="book" className="font-bebas-neue text-3xl text-light-100">Results</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl bg-dark-300">
          <table className="w-full min-w-[520px] text-left text-sm text-light-100">
            <caption className="sr-only">Marks and overall result per student</caption>
            <thead><tr className="text-light-500">
              <th scope="col" className="p-3">Student</th>
              {book.assessments.map((a) => <th key={a.id} scope="col" className="p-3">{a.title} <span className="font-normal">/{a.maxScore}</span></th>)}
              <th scope="col" className="p-3">Overall</th><th scope="col" className="p-3">Grade</th>
            </tr></thead>
            <tbody>
              {book.rows.length === 0 && <tr><td className="p-3" colSpan={book.assessments.length + 3}>Nobody is enrolled yet.</td></tr>}
              {book.rows.map((r) => (
                <tr key={r.membershipId} className="border-t border-dark-600">
                  <th scope="row" className="p-3 font-medium text-white">{r.name}</th>
                  {book.assessments.map((a) => <td key={a.id} className="p-3">{r.scores[a.id] ?? "—"}</td>)}
                  <td className="p-3 font-semibold">{percentLabel(r.percent)}</td>
                  <td className="p-3 font-semibold text-white">{r.grade ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-light-500">Overall is the weighted average of the assessments that have been marked. Unmarked assessments are ignored until marks are entered.</p>
      </section>
    </>
  );
};
export default Page;
