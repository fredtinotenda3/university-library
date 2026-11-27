import Image from "next/image";
import BookCover from "@/components/BookCover";

interface Props {
  book: Book;
  /** The borrow call-to-action, rendered by the page that knows the member's state. */
  children?: React.ReactNode;
}

const BookOverview = ({ book, children }: Props) => {
  const { title, author, genre, rating, totalCopies, availableCopies, description, coverColor, coverUrl } = book;
  return (
    <section className="book-overview">
      <div className="flex flex-1 flex-col gap-5">
        <h1>{title}</h1>

        <div className="book-info">
          <p>By <span className="font-semibold text-light-200">{author}</span></p>
          <p>Category <span className="font-semibold text-light-200">{genre}</span></p>
          <div className="flex flex-row items-center gap-1">
            <Image src="/icons/star.svg" alt="Rating" width={22} height={22} />
            <p>{rating}/5</p>
          </div>
        </div>

        <div className="book-copies">
          <p>Total copies <span>{totalCopies}</span></p>
          <p>Available <span>{availableCopies}</span></p>
        </div>

        <p className="book-description">{description}</p>

        {children}
      </div>

      <div className="relative flex flex-1 justify-center">
        <div className="relative">
          <BookCover variant="wide" className="z-10" coverColor={coverColor} coverImage={coverUrl} />
          <div className="absolute left-16 top-10 rotate-12 opacity-40 max-sm:hidden" aria-hidden="true">
            <BookCover variant="wide" coverColor={coverColor} coverImage={coverUrl} />
          </div>
        </div>
      </div>
    </section>
  );
};

export default BookOverview;
