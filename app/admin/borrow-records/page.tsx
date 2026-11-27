import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import Pagination from "@/components/Pagination";
import { ReturnButton } from "@/components/admin/ActionButtons";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { listAdminLoans, type LoanFilter } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";
import { one, oneOf, pageParam } from "@/lib/search-params";
import { formatDate } from "@/platform/time";

export const metadata: Metadata = { title: "Loans · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const FILTERS: { key: LoanFilter; label: string }[] = [
  { key: "active", label: "On loan" },
  { key: "overdue", label: "Overdue" },
  { key: "returned", label: "Returned" },
  { key: "all", label: "All" },
];

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const filter = oneOf(one(raw.filter), FILTERS.map((f) => f.key), "active");
  const ctx = await requirePagePermission("loans:manage", "/admin");
  const result = await inTenant(ctx, (tx) => listAdminLoans(tx, { filter, page: pageParam(raw), timezone: ctx.timezone }));

  return (
    <>
      <Header title="Loans" subtitle="Record returns and follow up on overdue books" />
      <section className="w-full rounded-2xl bg-white p-7">
        <nav aria-label="Filter loans" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <Link key={f.key} href={`/admin/borrow-records?filter=${f.key}`} aria-current={filter === f.key ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ${filter === f.key ? "bg-primary-admin text-white" : "bg-light-300 text-dark-400 hover:bg-light-400"}`}>
              {f.label}
            </Link>
          ))}
        </nav>

        <div className="mt-6">
          <Table caption="Loans">
            <thead><tr><Th>Book</Th><Th>Member</Th><Th>Borrowed</Th><Th>Due</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {result.items.length === 0 && <EmptyRow cols={6} message="No loans in this view." />}
              {result.items.map((l) => (
                <tr key={l.id}>
                  <Td className="font-semibold">{l.title}</Td>
                  <Td><p>{l.memberName}</p><p className="text-xs text-light-500">{l.memberNumber}</p></Td>
                  <Td>{formatDate(l.borrowDate.toISOString().slice(0, 10))}</Td>
                  <Td>{formatDate(l.dueDate)}</Td>
                  <Td>
                    {l.status === "RETURNED" ? <Badge tone="gray">Returned {formatDate(l.returnDate!)}</Badge>
                      : l.isOverdue ? <Badge tone="red">Overdue {-l.daysLeft}d</Badge>
                      : <Badge tone="green">On loan</Badge>}
                  </Td>
                  <Td className="text-right">{l.status === "BORROWED" && <ReturnButton recordId={l.id} title={l.title} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination theme="light" basePath="/admin/borrow-records" params={{ filter: filter === "active" ? undefined : filter }} page={result.page} pageCount={result.pageCount} total={result.total} />
      </section>
    </>
  );
};
export default Page;
