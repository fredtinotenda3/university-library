import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BookOverview from "@/components/BookOverview";
import BookVideo from "@/components/BookVideo";
import BorrowBook from "@/components/BorrowBook";
import { requireContext } from "@/platform/auth/context";
import { getBook } from "@/modules/library/service";
import { borrowStateFor, inTenant } from "@/modules/library/queries";
import { uuidSchema } from "@/lib/validations";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Book" };

const Page = async ({ params }: Props) => {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();

  const ctx = await requireContext();
  const data = await inTenant(ctx, async (tx) => {
    const book = await getBook(tx, id);
    return book ? { book, borrow: await borrowStateFor(tx, ctx, book) } : null;
  });
  if (!data) notFound();
  const { book, borrow } = data;

  return (
    <>
      <BookOverview book={book}>
        <BorrowBook bookId={book.id} state={borrow.state} dueDateLabel={borrow.dueDateLabel} />
      </BookOverview>

      <div className="book-details">
        <div className="flex-[1.5]">
          <section className="flex flex-col gap-7">
            <h3>Video</h3>
            <BookVideo videoUrl={book.videoUrl} />
          </section>
          <section className="mt-10 flex flex-col gap-7">
            <h3>Summary</h3>
            <div className="space-y-5 text-xl text-light-100">
              {book.summary.split("\n").map((line, i) => (line.trim() ? <p key={i}>{line}</p> : null))}
            </div>
          </section>
        </div>
      </div>
    </>
  );
};
export default Page;
