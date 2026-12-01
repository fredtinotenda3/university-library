import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listAcademicYears, listSubjects } from "@/modules/academics/service";
import {
  createAcademicYearAction,
  createSubjectAction,
  setCurrentAcademicYearAction,
} from "@/modules/academics/actions";

export const metadata: Metadata = { title: "Academics · Admin" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const [years, subjects] = await inTenant(ctx, (tx) => Promise.all([listAcademicYears(tx), listSubjects(tx)]));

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
                    {!y.isCurrent && (
                      <ActionButton action={setCurrentAcademicYearAction} values={{ id: y.id }} label="Make current" ariaLabel={`Make ${y.name} the current academic year`} successMessage="Current year updated" />
                    )}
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
            <thead><tr><Th>Code</Th><Th>Name</Th></tr></thead>
            <tbody>
              {subjects.length === 0 && <EmptyRow cols={2} message="No subjects yet. Add one below." />}
              {subjects.map((s) => (<tr key={s.id}><Td className="font-semibold">{s.code}</Td><Td>{s.name}</Td></tr>))}
            </tbody>
          </Table>
        </div>
        <h3 className="mt-8 text-base font-semibold text-dark-400">Add a subject</h3>
        <ActionForm action={createSubjectAction} submitLabel="Add subject" successMessage="Subject added" className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Code" name="code" required hint="For example MATH101 (saved in capitals)" />
          <Field label="Name" name="name" required />
        </ActionForm>
      </section>
    </>
  );
};
export default Page;
