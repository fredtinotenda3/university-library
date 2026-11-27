import Link from "next/link";
import BookList from "@/components/BookList";
import BookOverview from "@/components/BookOverview";
import BorrowBook from "@/components/BorrowBook";
import { requireContext } from "@/platform/auth/context";
import { latestBooks } from "@/modules/library/service";
import { borrowStateFor, inTenant } from "@/modules/library/queries";

const Home = async () => {
  const ctx = await requireContext();
  const { books, hero } = await inTenant(ctx, async (tx) => {
    const books = await latestBooks(tx, 11);
    const hero = books[0] ? await borrowStateFor(tx, ctx, books[0]) : null;
    return { books, hero };
  });

  if (books.length === 0) {
    return (
      <section className="library">
        <p className="library-subtitle">{ctx.institutionName}</p>
        <h1 className="library-title">The shelves are empty</h1>
        <p className="mt-4 text-light-100">No books have been added yet. Please check back soon.</p>
      </section>
    );
  }

  return (
    <>
      <BookOverview book={books[0]}>
        {hero && <BorrowBook bookId={books[0].id} state={hero.state} dueDateLabel={hero.dueDateLabel} />}
      </BookOverview>

      <BookList title="Latest books" books={books.slice(1)} containerClassName="mt-28" />

      <div className="mt-12">
        <Link href="/library" className="font-semibold text-primary underline-offset-4 hover:underline">
          Browse the full catalogue →
        </Link>
      </div>
    </>
  );
};

export default Home;
