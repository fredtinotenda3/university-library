import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/admin/ActionForm";
import { deleteBookAction } from "@/modules/manage/actions";
import Header from "@/components/admin/Header";
import AdminSearch from "@/components/admin/AdminSearch";
import Pagination from "@/components/Pagination";
import { Table, Th, Td, EmptyRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/platform/auth/context";
import { listBooks } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";
import { one, pageParam } from "@/lib/search-params";

export const metadata: Metadata = { title: "Books · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const q = one(raw.q)?.slice(0, 100);
  const ctx = await requirePagePermission("books:manage", "/admin");
  const result = await inTenant(ctx, (tx) => listBooks(tx, { q, page: pageParam(raw), pageSize: 15 }));

  return (
    <>
      <Header title="Books" subtitle="Manage the catalogue" />
      <section className="w-full rounded-2xl bg-white p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <AdminSearch action="/admin/books" q={q} placeholder="Search by title, author or category" />
          <Button className="bg-primary-admin" asChild>
            <Link href="/admin/books/new" className="text-white">+ Add a book</Link>
          </Button>
        </div>

        <div className="mt-7">
          <Table caption="Books in the catalogue">
            <thead><tr><Th>Title</Th><Th>Author</Th><Th>Category</Th><Th>Availability</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>
              {result.items.length === 0 && <EmptyRow cols={5} message={q ? "No books match your search." : "No books yet. Add the first one."} />}
              {result.items.map((b) => (
                <tr key={b.id}>
                  <Td className="font-semibold">{b.title}</Td>
                  <Td>{b.author}</Td>
                  <Td>{b.genre}</Td>
                  <Td>
                    <Badge tone={b.availableCopies === 0 ? "red" : "green"}>{b.availableCopies} of {b.totalCopies} in</Badge>
                  </Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end gap-3">
                      <Link href={`/admin/books/${b.id}/edit`} className="font-semibold text-primary-admin hover:underline" aria-label={`Edit ${b.title}`}>Edit</Link>
                      <ActionButton action={deleteBookAction} values={{ id: b.id }} label="Delete" ariaLabel={`Delete ${b.title}`} confirm={`Delete “${b.title}”? This only works if it has never been borrowed.`} successMessage="Book deleted" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        <Pagination theme="light" basePath="/admin/books" params={{ q }} page={result.page} pageCount={result.pageCount} total={result.total} />
      </section>
    </>
  );
};
export default Page;
