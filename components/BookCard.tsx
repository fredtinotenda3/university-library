import Link from "next/link";
import BookCover from "@/components/BookCover";
import { Badge } from "@/components/ui/badge";

const BookCard = ({
  id,
  title,
  genre,
  coverColor,
  coverUrl,
  availableCopies,
}: Pick<Book, "id" | "title" | "genre" | "coverColor" | "coverUrl" | "availableCopies">) => (
  <li>
    <Link
      href={`/books/${id}`}
      className="block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
    >
      <BookCover coverColor={coverColor} coverImage={coverUrl} />
      <div className="mt-4 max-w-28 xs:max-w-40">
        <p className="book-title">{title}</p>
        <p className="book-genre">{genre}</p>
        {availableCopies <= 0 && <Badge tone="dark" className="mt-2">All copies on loan</Badge>}
      </div>
    </Link>
  </li>
);

export default BookCard;
