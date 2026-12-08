import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { deleteAcademicYearAction, deleteSubjectAction, updateAcademicYearAction, updateSubjectAction } from "@/modules/manage/actions";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listAcademicYears, listSubjects } from "@/modules/academics/service";
import { getGradeScale } from "@/modules/academics/grade-scale";
import { formatScaleText } from "@/modules/academics/grade-calc";
import {
  createAcademicYearAction,
  createSubjectAction,
  resetGradeScaleAction,
  setCurrentAcademicYearAction,
  setGradeScaleAction,
} from "@/modules/academics/actions";

export const metadata: Metadata = { title: "Academics · Admin" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const [years, subjects, grading] = await inTenant(ctx, async (tx) => [await listAcademicYears(tx), await listSubjects(tx), await getGradeScale(tx, ctx.institutionId)] as const);

  return (
    <>
      <Header title="Academics" subtitle="Academic years and subjects used by your classes" />

      <section aria-labelledby="years" className="w-full rounded-2xl bg-white p-7">
        <h2 id="years" className="text-xl font-semibold text-dark-400">Academic years</h2>
        <div className="mt-4">
          <Table caption="Academic years">
            <thead><tr><Th>Name</Th><Th>Starts</Th><Th>Ends</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {years.length === 0 && <EmptyRow cols={5} message="No academic years yet. Add one below." />}
              {years.map((y) => (
                <tr key={y.id}>
                  <Td className="font-semibold">{y.name}</Td>
                  <Td>{y.startDate}</Td>
                  <Td>{y.endDate}</Td>
                  <Td>{y.isCurrent ? <Badge tone="green">current</Badge> : <Badge>past or upcoming</Badge>}</Td>
                  <Td>
                    <div className="flex flex-wrap items-start gap-2">
                      {!y.isCurrent && (
                        <ActionButton action={setCurrentAcademicYearAction} values={{ id: y.id }} label="Make current" ariaLabel={`Make ${y.name} the current academic year`} successMessage="Current year updated" />
                      )}
                      <Disclosure label="Edit">
                        <ActionForm action={updateAcademicYearAction} extra={{ id: y.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Academic year saved" className="grid gap-3">
                          <Field label="Name" name="name" id={`y-name-${y.id}`} defaultValue={y.name} required />
                          <Field label="Start date" name="startDate" id={`y-start-${y.id}`} type="date" defaultValue={y.startDate} required />
                          <Field label="End date" name="endDate" id={`y-end-${y.id}`} type="date" defaultValue={y.endDate} required />
                        </ActionForm>
                      </Disclosure>
                      <ActionButton action={deleteAcademicYearAction} values={{ id: y.id }} label="Delete" ariaLabel={`Delete academic year ${y.name}`} confirm={`Delete ${y.name}? This only works if it has no classes.`} successMessage="Academic year deleted" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        <h3 className="mt-8 text-base font-semibold text-dark-400">Add an academic year</h3>
        <ActionForm action={createAcademicYearAction} submitLabel="Add academic year" successMessage="Academic year added" className="mt-3 grid gap-4 sm:grid-cols-3">
          <Field label="Name" name="name" required hint="For example 2026 or 2026/27" />
          <Field label="Start date" name="startDate" type="date" required />
          <Field label="End date" name="endDate" type="date" required />
          <label className="flex items-center gap-2 text-sm text-dark-500 sm:col-span-3">
            <input type="checkbox" name="isCurrent" value="true" /> Make this the current academic year
          </label>
        </ActionForm>
      </section>

      <section aria-labelledby="subjects" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="subjects" className="text-xl font-semibold text-dark-400">Subjects</h2>
        <div className="mt-4">
          <Table caption="Subjects">
            <thead><tr><Th>Code</Th><Th>Name</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {subjects.length === 0 && <EmptyRow cols={3} message="No subjects yet. Add one below." />}
              {subjects.map((s) => (
                <tr key={s.id}>
                  <Td className="font-semibold">{s.code}</Td>
                  <Td>{s.name}</Td>
                  <Td>
                    <div className="flex flex-wrap items-start gap-2">
                      <Disclosure label="Edit">
                        <ActionForm action={updateSubjectAction} extra={{ id: s.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Subject saved" className="grid gap-3">
                          <Field label="Code" name="code" id={`s-code-${s.id}`} defaultValue={s.code} required />
                          <Field label="Name" name="name" id={`s-name-${s.id}`} defaultValue={s.name} required />
                        </ActionForm>
                      </Disclosure>
                      <ActionButton action={deleteSubjectAction} values={{ id: s.id }} label="Delete" ariaLabel={`Delete subject ${s.code}`} confirm={`Delete ${s.code}? This only works if no class uses it.`} successMessage="Subject deleted" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <h3 className="mt-8 text-base font-semibold text-dark-400">Add a subject</h3>
        <ActionForm action={createSubjectAction} submitLabel="Add subject" successMessage="Subject added" className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Code" name="code" required hint="For example MATH101 (saved in capitals)" />
          <Field label="Name" name="name" required />
        </ActionForm>
      </section>

      <section aria-labelledby="scale" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="scale" className="text-xl font-semibold text-dark-400">Grade scale</h2>
        <p className="mt-1 text-sm text-slate-600">
          {grading.isCustom ? "Your institution's own scale is in use." : "The default scale is in use."} It turns a percentage into a grade on results and report cards.
        </p>
        <ActionForm action={setGradeScaleAction} resetOnSuccess={false} submitLabel="Save grade scale" successMessage="Grade scale saved" className="mt-4 grid gap-4">
          <Field label="Bands" name="scale" hint="One band per line: the lowest percentage, then the grade. One band must start at 0. Example: 75 A">
            <textarea id="f-scale" name="scale" rows={8} required defaultValue={formatScaleText(grading.scale)} className="book-form_input w-full max-w-xs rounded-md px-4 py-2 font-mono" />
          </Field>
        </ActionForm>
        {grading.isCustom && (
          <div className="mt-3">
            <ActionButton action={resetGradeScaleAction} values={{}} label="Use the default scale" ariaLabel="Go back to the default grade scale" confirm="Go back to the default grade scale?" successMessage="Default scale restored" />
          </div>
        )}
      </section>
    </>
  );
};
export default Page;
