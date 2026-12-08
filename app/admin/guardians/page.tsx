import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { updateGuardianRelationshipAction } from "@/modules/manage/actions";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listPeople } from "@/modules/academics/service";
import { listLinks } from "@/modules/guardians/service";
import { listOpenInvites } from "@/modules/guardians/invites";
import { inviteGuardianAction, linkGuardianAction, revokeInviteAction, revokeLinkAction } from "@/modules/guardians/actions";
import { formatDate } from "@/platform/time";
import { GUARDIAN_RELATIONSHIP_LABEL } from "@/lib/validations";

export const metadata: Metadata = { title: "Parents and guardians · Admin" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:manage", "/admin");
  const { links, people, invites } = await inTenant(ctx, async (tx) => ({ links: await listLinks(tx, ctx.institutionId), people: await listPeople(tx), invites: await listOpenInvites(tx, ctx.institutionId) }));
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
                  <Td>
                    <div className="flex flex-wrap items-start gap-2">
                      <Disclosure label="Edit">
                        <ActionForm action={updateGuardianRelationshipAction} extra={{ id: l.id }} resetOnSuccess={false} submitLabel="Save" successMessage="Relationship saved" className="grid gap-3">
                          <Field label="Relationship" name="relationship" id={`g-rel-${l.id}`}>
                            <select id={`g-rel-${l.id}`} name="relationship" defaultValue={l.relationship} className={selectClass}>
                              {Object.entries(GUARDIAN_RELATIONSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                          </Field>
                        </ActionForm>
                      </Disclosure>
                      <ActionButton action={revokeLinkAction} values={{ id: l.id }} label="Remove" ariaLabel={`Remove ${l.guardianName} as guardian of ${l.studentName}`} confirm={`Remove ${l.guardianName}'s access to ${l.studentName}?`} successMessage="Link removed" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>


        <h3 className="mt-8 text-base font-semibold text-dark-400">Invite a parent or guardian by e-mail</h3>
        <p className="mt-1 text-sm text-slate-600">They get a link, sign in with that address and accept. Nothing is shared until they do. People without an account are given one; enter their name.</p>
        <ActionForm action={inviteGuardianAction} submitLabel="Send invitation" successMessage="Invitation saved" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="f-inviteStudent" label="Student" name="studentMembershipId" required>
            <select id="f-inviteStudent" name="studentMembershipId" required defaultValue="" className={selectClass}><option value="" disabled>Choose a student</option>{options}</select>
          </Field>
          <Field id="f-inviteEmail" label="Parent's e-mail" name="email" type="email" required />
          <Field id="f-inviteName" label="Parent's full name" name="fullName" hint="Only needed if they have no account yet" />
          <Field id="f-inviteRelationship" label="Relationship" name="relationship" required>
            <select id="f-inviteRelationship" name="relationship" required defaultValue="" className={selectClass}>
              <option value="" disabled>Choose</option>
              {Object.entries(GUARDIAN_RELATIONSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </ActionForm>

        <h3 className="mt-8 text-base font-semibold text-dark-400">Waiting for a reply ({invites.length})</h3>
        <div className="mt-3">
          <Table caption="Open invitations">
            <thead><tr><Th>E-mail</Th><Th>Student</Th><Th>Relationship</Th><Th>Expires</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {invites.length === 0 && <EmptyRow cols={5} message="No open invitations." />}
              {invites.map((i) => (
                <tr key={i.id}>
                  <Td className="font-semibold">{i.email}</Td>
                  <Td>{i.studentName} ({i.studentNumber})</Td>
                  <Td>{GUARDIAN_RELATIONSHIP_LABEL[i.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABEL] ?? i.relationship}</Td>
                  <Td>{i.expired ? "Expired" : formatDate(i.expiresAt.toISOString().slice(0, 10))}</Td>
                  <Td><ActionButton action={revokeInviteAction} values={{ id: i.id }} label="Remove" ariaLabel={`Remove the invitation to ${i.email}`} confirm={`Remove the invitation to ${i.email}?`} successMessage="Invitation removed" /></Td>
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
