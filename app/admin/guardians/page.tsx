import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listPeople } from "@/modules/academics/service";
import { listLinks } from "@/modules/guardians/service";
import { linkGuardianAction, revokeLinkAction } from "@/modules/guardians/actions";
import { GUARDIAN_RELATIONSHIP_LABEL } from "@/lib/validations";

export const metadata: Metadata = { title: "Parents and guardians · Admin" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const { links, people } = await inTenant(ctx, async (tx) => ({ links: await listLinks(tx, ctx.institutionId), people: await listPeople(tx) }));
  const options = people.map((p) => <option key={p.membershipId} value={p.membershipId}>{p.name} ({p.memberNumber})</option>);

  return (
    <>
      <Header title="Parents and guardians" subtitle="Give a parent or guardian read-only access to a student's results, attendance, timetable and fees" />
      <section aria-labelledby="links" className="w-full rounded-2xl bg-white p-7">
        <h2 id="links" className="text-xl font-semibold text-dark-400">Links ({links.length})</h2>
        <div className="mt-4">
          <Table caption="Parent and guardian links">
            <thead><tr><Th>Parent or guardian</Th><Th>Student</Th><Th>Relationship</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {links.length === 0 && <EmptyRow cols={4} message="No links yet." />}
              {links.map((l) => (
                <tr key={l.id}>
                  <Td className="font-semibold">{l.guardianName}</Td>
                  <Td>{l.studentName} ({l.studentNumber})</Td>
                  <Td>{GUARDIAN_RELATIONSHIP_LABEL[l.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABEL] ?? l.relationship}</Td>
                  <Td><ActionButton action={revokeLinkAction} values={{ id: l.id }} label="Remove" ariaLabel={`Remove ${l.guardianName} as guardian of ${l.studentName}`} confirm={`Remove ${l.guardianName}'s access to ${l.studentName}?`} successMessage="Link removed" /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        <h3 className="mt-8 text-base font-semibold text-dark-400">Link a parent or guardian</h3>
        <p className="mt-1 text-sm text-slate-600">Both people must already be approved members. They see only what is shown here for this student: published results, attendance, timetable and fees.</p>
        <ActionForm action={linkGuardianAction} submitLabel="Link" successMessage="Linked" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Parent or guardian" name="guardianMembershipId" required>
            <select id="f-guardianMembershipId" name="guardianMembershipId" required defaultValue="" className={selectClass}><option value="" disabled>Choose a person</option>{options}</select>
          </Field>
          <Field label="Student" name="studentMembershipId" required>
            <select id="f-studentMembershipId" name="studentMembershipId" required defaultValue="" className={selectClass}><option value="" disabled>Choose a student</option>{options}</select>
          </Field>
          <Field label="Relationship" name="relationship" required>
            <select id="f-relationship" name="relationship" required defaultValue="" className={selectClass}>
              <option value="" disabled>Choose</option>
              {Object.entries(GUARDIAN_RELATIONSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </ActionForm>
      </section>
    </>
  );
};
export default Page;
