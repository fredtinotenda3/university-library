import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { getClassDetail, listPeople } from "@/modules/academics/service";
import { enrolAction, updateClassAction, withdrawAction } from "@/modules/academics/actions";
import { formatInZone } from "@/platform/time";

export const metadata: Metadata = { title: "Class · Admin" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const data = await inTenant(ctx, async (tx) => {
    const cls = await getClassDetail(tx, id.data);
    return cls ? { cls, people: await listPeople(tx) } : null;
  });
  if (!data) notFound();
  const { cls, people } = data;
  const enrolled = new Set(cls.roster.map((r) => r.membershipId));
  const candidates = people.filter((p) => !enrolled.has(p.membershipId));

  return (
    <>
      <Header title={cls.name} subtitle={`${cls.yearName}${cls.subjectCode ? ` · ${cls.subjectCode} ${cls.subjectName}` : ""}`} />
      <p className="mb-4 flex gap-4"><Link href="/admin/classes" className="text-sm font-semibold text-primary-admin hover:underline">← All classes</Link><Link href={`/teach/classes/${cls.id}`} className="text-sm font-semibold text-primary-admin hover:underline">Take attendance</Link></p>

      <section aria-labelledby="settings" className="w-full rounded-2xl bg-white p-7">
        <h2 id="settings" className="text-xl font-semibold text-dark-400">Teacher and capacity</h2>
        <ActionForm action={updateClassAction} extra={{ classId: cls.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Class updated" className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Teacher" name="teacherMembershipId">
            <select id="f-teacherMembershipId" name="teacherMembershipId" defaultValue={cls.teacherMembershipId ?? ""} className={selectClass}>
              <option value="">Unassigned</option>
              {people.map((p) => <option key={p.membershipId} value={p.membershipId}>{p.name} ({p.memberNumber})</option>)}
            </select>
          </Field>
          <Field label="Capacity" name="capacity" type="number" defaultValue={cls.capacity} hint="Leave empty for no limit" />
        </ActionForm>
      </section>

      <section aria-labelledby="roster" className="mt-6 w-full rounded-2xl bg-white p-7">
        <h2 id="roster" className="text-xl font-semibold text-dark-400">Enrolled ({cls.roster.length}{cls.capacity ? ` / ${cls.capacity}` : ""})</h2>
        <div className="mt-4">
          <Table caption="Enrolled people">
            <thead><tr><Th>Name</Th><Th>ID number</Th><Th>Enrolled</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {cls.roster.length === 0 && <EmptyRow cols={4} message="Nobody is enrolled yet." />}
              {cls.roster.map((r) => (
                <tr key={r.enrolmentId}>
                  <Td className="font-semibold">{r.name}</Td>
                  <Td>{r.memberNumber}</Td>
                  <Td>{formatInZone(r.enrolledAt, ctx.timezone)}</Td>
                  <Td className="flex flex-wrap items-center gap-2"><Link href={`/admin/reports/${r.membershipId}`} className="text-sm font-semibold text-primary-admin hover:underline" aria-label={`Report card for ${r.name}`}>Report card</Link><ActionButton action={withdrawAction} values={{ id: r.enrolmentId }} label="Withdraw" ariaLabel={`Withdraw ${r.name} from ${cls.name}`} confirm={`Withdraw ${r.name} from this class?`} successMessage="Withdrawn" /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        <h3 className="mt-8 text-base font-semibold text-dark-400">Enrol someone</h3>
        {candidates.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">Every approved member is already enrolled.</p>
        ) : (
          <ActionForm action={enrolAction} extra={{ classId: cls.id }} submitLabel="Enrol" successMessage="Enrolled" className="mt-3 grid gap-4 sm:grid-cols-2">
            <Field label="Person" name="membershipId" required>
              <select id="f-membershipId" name="membershipId" required defaultValue="" className={selectClass}>
                <option value="" disabled>Choose a person</option>
                {candidates.map((p) => <option key={p.membershipId} value={p.membershipId}>{p.name} ({p.memberNumber})</option>)}
              </select>
            </Field>
          </ActionForm>
        )}
      </section>
    </>
  );
};
export default Page;
