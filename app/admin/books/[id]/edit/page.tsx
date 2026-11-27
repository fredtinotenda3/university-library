import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import BookForm from "@/components/admin/forms/BookForm";
import { requirePagePermission } from "@/platform/auth/context";
import { getBook } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";
import { uuidSchema } from "@/lib/validations";

export const metadata: Metadata = { title: "Edit book · Admin" };

const Page = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requirePagePermission("books:manage", "/admin");
  const book = await inTenant(ctx, (tx) => getBook(tx, id));
  if (!book) notFound();

  return (
    <>
      <Button asChild className="back-btn"><Link href="/admin/books">← Back to books</Link></Button>
      <section className="w-full max-w-2xl"><BookForm book={book} /></section>
    </>
  );
};
export default Page;
