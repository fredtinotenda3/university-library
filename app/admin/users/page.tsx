import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import AdminSearch from "@/components/admin/AdminSearch";
import Pagination from "@/components/Pagination";
import Link from "next/link";
import { RoleSelect } from "@/components/admin/ActionButtons";
import ActionForm, { ActionButton, Field, selectClass } from "@/components/admin/ActionForm";
import Disclosure from "@/components/admin/Disclosure";
import { addMemberAction, setMemberActiveAction, updateMemberAction } from "@/modules/manage/actions";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { can, MEMBERSHIP_STATUSES } from "@/platform/auth/permissions";
import { listMembers } from "@/modules/members/service";
import { inTenant } from "@/modules/library/queries";
import { one, oneOf, pageParam } from "@/lib/search-params";
import { formatDate } from "@/platform/time";

export const metadata: Metadata = { title: "Members · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const TONE = { APPROVED: "green", PENDING: "amber", REJECTED: "red" } as const;

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const q = one(raw.q)?.slice(0, 100);
  const status = oneOf(one(raw.status), [...MEMBERSHIP_STATUSES, "ALL"] as const, "ALL");
  const ctx = await requirePagePermission("members:review", "/admin");
  const canManage = can(ctx.role, ctx.status, "members:manage");
  const canErase = can(ctx.role, ctx.status, "privacy:manage");
  const result = await inTenant(ctx, (tx) =>
    listMembers(tx, { q, status: status === "ALL" ? undefined : status, page: pageParam(raw) }),
  );

  return (
    <>
      <Header title="Members" subtitle="Everyone registered at your institution" />
      <section className="w-full rounded-2xl bg-white p-7">
        {canManage && (
          <div className="mb-6 flex flex-wrap items-start gap-3">
            <Disclosure label="+ Add a member">
              <ActionForm action={addMemberAction} submitLabel="Add and e-mail an invitation" successMessage="Member added" className="grid gap-3">
                <Field label="Full name" name="fullName" id="add-name" required />
                <Field label="E-mail" name="email" id="add-email" type="email" required hint="They receive a link to choose their own password." />
                <Field label="ID number" name="memberNumber" id="add-number" required hint="Student or staff number, at least 3 characters." />
                <Field label="Role" name="role" id="add-role">
                  <select id="add-role" name="role" defaultValue="MEMBER" className={selectClass}>
                    <option value="MEMBER">Student or member</option>
                    <option value="TEACHER">Teacher</option>
                  </select>
                </Field>
              </ActionForm>
            </Disclosure>
            <Link href="/admin/import" className="rounded-md border border-light-400 px-3 py-1.5 text-sm font-medium text-dark-400 hover:bg-light-300">Import many from a file</Link>
          </div>
        )}
        <AdminSearch action="/admin/users" q={q} hidden={{ status: status === "ALL" ? undefined : status }} placeholder="Search by name, email or ID number" />
        <nav aria-label="Filter by status" className="mt-5 flex flex-wrap gap-2">
          {(["ALL", ...MEMBERSHIP_STATUSES] as const).map((s) => (
            <a key={s} href={`/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(s === "ALL" ? {} : { status: s }) })}`}
              aria-current={status === s ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${status === s ? "bg-primary-admin text-white" : "bg-light-300 text-dark-400 hover:bg-light-400"}`}>
              {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
            </a>
          ))}
        </nav>

        <div className="mt-6">
          <Table caption="Members">
            <thead><tr><Th>Name</Th><Th>ID number</Th><Th>Status</Th><Th>Role</Th><Th>Joined</Th>{canManage && <Th><span className="sr-only">Actions</span></Th>}</tr></thead>
            <tbody>
              {result.items.length === 0 && <EmptyRow cols={canManage ? 6 : 5} message="No members match." />}
              {result.items.map((m) => (
                <tr key={m.membershipId}>
                  <Td><p className="font-semibold">{m.fullName}</p><p className="text-xs text-light-500">{m.email}</p></Td>
                  <Td>{m.memberNumber}</Td>
                  <Td><Badge tone={TONE[m.status]}>{m.status.toLowerCase()}</Badge></Td>
                  <Td>
                    {canManage && m.status === "APPROVED" ? (
                      <RoleSelect membershipId={m.membershipId} role={m.role} name={m.fullName} disabled={m.userId === ctx.userId} />
                    ) : (
                      m.role.toLowerCase()
                    )}
                  </Td>
                  <Td>{formatDate(m.createdAt.toISOString().slice(0, 10))}</Td>
                  {canManage && (
                    <Td>
                      <div className="flex flex-wrap items-start gap-2">
                        <Disclosure label="Edit">
                          <ActionForm action={updateMemberAction} extra={{ membershipId: m.membershipId }} resetOnSuccess={false} submitLabel="Save" successMessage="Member saved" className="grid gap-3">
                            <Field label="Full name" name="fullName" id={`m-name-${m.membershipId}`} defaultValue={m.fullName} required />
                            <Field label="ID number" name="memberNumber" id={`m-num-${m.membershipId}`} defaultValue={m.memberNumber} required />
                          </ActionForm>
                        </Disclosure>
                        {m.userId !== ctx.userId && m.status === "APPROVED" && (
                          <ActionButton action={setMemberActiveAction} values={{ membershipId: m.membershipId, active: false }} label="Deactivate" ariaLabel={`Deactivate ${m.fullName}`} confirm={`Deactivate ${m.fullName}? They will not be able to sign in here until you reactivate them.`} successMessage="Member deactivated" />
                        )}
                        {m.status === "REJECTED" && (
                          <ActionButton action={setMemberActiveAction} values={{ membershipId: m.membershipId, active: true }} label="Reactivate" ariaLabel={`Reactivate ${m.fullName}`} successMessage="Member reactivated" />
                        )}
                        {canErase && m.userId !== ctx.userId && (
                          <Link href="/admin/privacy" className="self-center text-sm font-semibold text-red-700 hover:underline" aria-label={`Erase ${m.fullName} permanently`}>Erase…</Link>
                        )}
                      </div>
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination theme="light" basePath="/admin/users" params={{ q, status: status === "ALL" ? undefined : status }} page={result.page} pageCount={result.pageCount} total={result.total} />
      </section>
    </>
  );
};
export default Page;
