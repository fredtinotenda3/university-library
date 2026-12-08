import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { deleteClassAction, renameClassAction } from "@/modules/manage/actions";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listAcademicYears, listClasses, listPeople, listSubjects } from "@/modules/academics/service";
import { createClassAction } from "@/modules/academics/actions";
import { one } from "@/lib/search-params";
import { z } from "zod";

export const metadata: Metadata = { title: "Classes · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const yearParam = z.string().uuid().safeParse(one(raw.year));
  const yearId = yearParam.success ? yearParam.data : undefined;
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const { years, subjects, people, items } = await inTenant(ctx, async (tx) => ({
    years: await listAcademicYears(tx),
    subjects: await listSubjects(tx),
    people: await listPeople(tx),
    items: await listClasses(tx, { yearId }),
  }));
  const current = years.find((y) => y.isCurrent);

  return (
    <>
      <Header title="Classes" subtitle="Teaching groups, teachers and enrolment" />
      <section className="w-full rounded-2xl bg-white p-7">
        <nav aria-label="Filter by academic year" className="flex flex-wrap gap-2">
          {[{ id: undefined, name: "All years" }, ...years].map((y) => (
            <Link key={y.id ?? "all"} href={y.id ? `/admin/classes?year=${y.id}` : "/admin/classes"} aria-current={yearId === y.id ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${yearId === y.id ? "bg-primary-admin text-white" : "bg-light-300 text-dark-400 hover:bg-light-400"}`}>
              {y.name}
            </Link>
          ))}
        </nav>
        <div className="mt-6">
          <Table caption="Classes">
            <thead><tr><Th>Class</Th><Th>Year</Th><Th>Subject</Th><Th>Teacher</Th><Th>Enrolled</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {items.length === 0 && <EmptyRow cols={6} message={years.length === 0 ? "Add an academic year first (Academics), then create classes." : "No classes yet."} />}
              {items.map((c) => (
                <tr key={c.id}>
                  <Td><Link href={`/admin/classes/${c.id}`} className="font-semibold text-primary-admin underline-offset-2 hover:underline">{c.name}</Link></Td>
                  <Td>{c.yearName}</Td>
                  <Td>{c.subjectCode ? `${c.subjectCode} · ${c.subjectName}` : <span className="text-light-500">—</span>}</Td>
                  <Td>{c.teacherName ?? <span className="text-light-500">Unassigned</span>}</Td>
                  <Td>{c.enrolled}{c.capacity ? ` / ${c.capacity}` : ""}</Td>
                  <Td>
                    <div className="flex flex-wrap items-start gap-2">
                      <Disclosure label="Edit">
                        <ActionForm action={renameClassAction} extra={{ id: c.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Class saved" className="grid gap-3">
                          <Field label="Class name" name="name" id={`c-name-${c.id}`} defaultValue={c.name} required />
                          <Field label="Subject" name="subjectId" id={`c-subject-${c.id}`}>
                            <select id={`c-subject-${c.id}`} name="subjectId" defaultValue={c.subjectId ?? ""} className={selectClass}>
                              <option value="">No subject</option>
                              {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                            </select>
                          </Field>
                        </ActionForm>
                        <p className="mt-2 text-xs text-slate-500">The teacher and capacity are changed on the class page.</p>
                      </Disclosure>
                      <ActionButton action={deleteClassAction} values={{ id: c.id }} label="Delete" ariaLabel={`Delete class ${c.name}`} confirm={`Delete ${c.name}? This only works if nobody is enrolled and it has no assessments, attendance or notices.`} successMessage="Class deleted" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        {years.length > 0 && (
          <>
            <h2 className="mt-8 text-base font-semibold text-dark-400">Create a class</h2>
            <ActionForm action={createClassAction} submitLabel="Create class" successMessage="Class created" className="mt-3 grid gap-4 sm:grid-cols-2">
              <Field label="Class name" name="name" required hint="For example Form 1A or MATH101 Group B" />
              <Field label="Academic year" name="academicYearId" required>
                <select id="f-academicYearId" name="academicYearId" required defaultValue={yearId ?? current?.id ?? ""} className={selectClass}>
                  {years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.isCurrent ? " (current)" : ""}</option>)}
                </select>
              </Field>
              <Field label="Subject (optional)" name="subjectId">
                <select id="f-subjectId" name="subjectId" defaultValue="" className={selectClass}>
                  <option value="">No subject</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                </select>
              </Field>
              <Field label="Teacher (optional)" name="teacherMembershipId">
                <select id="f-teacherMembershipId" name="teacherMembershipId" defaultValue="" className={selectClass}>
                  <option value="">Unassigned</option>
                  {people.map((p) => <option key={p.membershipId} value={p.membershipId}>{p.name} ({p.memberNumber})</option>)}
                </select>
              </Field>
              <Field label="Capacity (optional)" name="capacity" type="number" hint="Leave empty for no limit" />
            </ActionForm>
          </>
        )}
      </section>
    </>
  );
};
export default Page;
