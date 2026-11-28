import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import AdminSearch from "@/components/admin/AdminSearch";
import Pagination from "@/components/Pagination";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { requirePagePermission } from "@/platform/auth/context";
import { auditLabel, auditSummary, listAudit } from "@/modules/audit/queries";
import { inTenant } from "@/modules/library/queries";
import { one, pageParam } from "@/lib/search-params";
import { formatInZone } from "@/platform/time";

export const metadata: Metadata = { title: "Activity log · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const q = one(raw.q)?.slice(0, 100);
  const ctx = await requirePagePermission("audit:read", "/admin");
  const result = await inTenant(ctx, (tx) => listAudit(tx, { q, page: pageParam(raw) }));

  return (
    <>
      <Header title="Activity log" subtitle="Who did what at your institution, newest first" />
      <section className="w-full rounded-2xl bg-white p-7">
        <AdminSearch action="/admin/audit" q={q} placeholder="Search by action, person or type" />
        <div className="mt-6">
          <Table caption="Activity log">
            <thead><tr><Th>When</Th><Th>Who</Th><Th>What</Th><Th>Details</Th></tr></thead>
            <tbody>
              {result.items.length === 0 && <EmptyRow cols={4} message="No activity recorded yet." />}
              {result.items.map((e) => (
                <tr key={e.id}>
                  <Td className="whitespace-nowrap">{formatInZone(e.createdAt, ctx.timezone)}</Td>
                  <Td>{e.actorName ?? <span className="text-light-500">System</span>}</Td>
                  <Td><p className="font-semibold">{auditLabel(e.action)}</p><p className="text-xs text-light-500">{e.action}</p></Td>
                  <Td className="max-w-xs break-words text-xs text-slate-500">{auditSummary(e.action, e.metadata)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination theme="light" basePath="/admin/audit" params={{ q }} page={result.page} pageCount={result.pageCount} total={result.total} />
      </section>
    </>
  );
};
export default Page;
