import BookCard from "@/components/BookCard";

interface Props {
  title: string;
  books: Book[];
  containerClassName?: string;
  emptyMessage?: string;
}

const BookList = ({ title, books, containerClassName, emptyMessage }: Props) => {
  if (books.length === 0 && !emptyMessage) return null;

  return (
    <section className={containerClassName} aria-labelledby={`list-${title}`}>
      <h2 id={`list-${title}`} className="font-bebas-neue text-4xl text-light-100">{title}</h2>
      {books.length === 0 ? (
        <p className="mt-6 text-light-100">{emptyMessage}</p>
      ) : (
        <ul className="book-list">
          {books.map((book) => (
            <BookCard key={book.id} {...book} />
          ))}
        </ul>
      )}
    </section>
  );
};
export default BookList;
