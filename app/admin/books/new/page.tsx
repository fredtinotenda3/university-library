import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import BookForm from "@/components/admin/forms/BookForm";
import { requirePagePermission } from "@/platform/auth/context";

export const metadata: Metadata = { title: "Add book · Admin" };

const Page = async () => {
  await requirePagePermission("books:manage", "/admin");
  return (
    <>
      <Button asChild className="back-btn"><Link href="/admin/books">← Back to books</Link></Button>
      <section className="w-full max-w-2xl"><BookForm /></section>
    </>
  );
};
export default Page;
