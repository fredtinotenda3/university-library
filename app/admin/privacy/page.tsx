import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import AdminSearch from "@/components/admin/AdminSearch";
import ActionForm, { Field } from "@/components/admin/ActionForm";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { listMembers } from "@/modules/members/service";
import { inTenant } from "@/modules/library/queries";
import { eraseMemberAction } from "@/modules/privacy/actions";
import { ERASED_PREFIX } from "@/modules/privacy/service";
import { one } from "@/lib/search-params";

export const metadata: Metadata = { title: "Data protection · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const q = (one((await searchParams).q) ?? "").trim().slice(0, 100);
  const ctx = await requirePagePermission("privacy:manage", "/admin");
  const result = q ? await inTenant(ctx, (tx) => listMembers(tx, { q, pageSize: 10 })) : null;

  return (
    <>
      <Header title="Data protection" subtitle="Answer a request for a person's data, or remove their identifiers" />
      <section aria-labelledby="find" className="w-full rounded-2xl bg-white p-7">
        <h2 id="find" className="text-xl font-semibold text-dark-400">Find a person</h2>
        <div className="mt-3"><AdminSearch action="/admin/privacy" q={q} placeholder="Name, e-mail or ID number" /></div>

        {result && (
          <div className="mt-6">
            <Table caption="People found">
              <thead><tr><Th>Person</Th><Th>ID number</Th><Th>Status</Th><Th>Data copy</Th><Th>Erase</Th></tr></thead>
              <tbody>
                {result.items.length === 0 && <EmptyRow cols={5} message="Nobody matches." />}
                {result.items.map((m) => {
                  const erased = m.memberNumber.startsWith(ERASED_PREFIX);
                  return (
                    <tr key={m.membershipId}>
                      <Td><p className="font-semibold">{m.fullName}</p><p className="text-xs text-light-500">{m.email}</p></Td>
                      <Td>{m.memberNumber}</Td>
                      <Td><Badge tone={erased ? "gray" : m.status === "APPROVED" ? "green" : m.status === "PENDING" ? "amber" : "red"}>{erased ? "erased" : m.status.toLowerCase()}</Badge></Td>
                      <Td><a href={`/admin/privacy/export?membershipId=${m.membershipId}`} className="text-sm font-semibold text-primary-admin hover:underline" aria-label={`Download the data held about ${m.fullName}`}>Download JSON</a></Td>
                      <Td>
                        {erased || m.userId === ctx.userId ? <span className="text-sm text-slate-500">—</span> : (
                          <details>
                            <summary className="cursor-pointer text-sm font-semibold text-red-700">Erase…</summary>
                            <ActionForm action={eraseMemberAction} extra={{ membershipId: m.membershipId }} submitLabel="Erase identifiers" successMessage="Erased" className="mt-2 grid gap-2">
                              <Field id={`reason-${m.membershipId}`} label={`Why erase ${m.fullName}?`} name="reason" required hint="Kept in the activity log" />
                            </ActionForm>
                          </details>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
      </section>

      <section aria-labelledby="what" className="mt-6 w-full rounded-2xl bg-white p-7 text-sm text-slate-700">
        <h2 id="what" className="text-xl font-semibold text-dark-400">What erasing does</h2>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Ends their access here, replaces their ID number, removes the ID card image, withdraws them from classes and removes parent links and open invitations.</li>
          <li>Keeps marks, attendance and fee records as the institution&apos;s own record. They no longer carry a usable ID number.</li>
          <li>Is refused while the person owes fees, has unreturned books, teaches a class, or is the only administrator.</li>
          <li>Does not remove the name and e-mail on their account. They do that themselves with “Delete my account” on their profile; if they cannot, follow the data protection runbook.</li>
        </ul>
      </section>
    </>
  );
};
export default Page;
