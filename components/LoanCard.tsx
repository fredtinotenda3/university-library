import Image from "next/image";
import Link from "next/link";
import BookCover from "@/components/BookCover";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/platform/time";
import type { Loan } from "@/modules/library/service";

const dueText = (l: Loan) => {
  if (l.status === "RETURNED") return `Returned ${formatDate(l.returnDate!)}`;
  if (l.daysLeft < 0) return `Overdue by ${-l.daysLeft} ${-l.daysLeft === 1 ? "day" : "days"}`;
  if (l.daysLeft === 0) return "Due today";
  return `${l.daysLeft} ${l.daysLeft === 1 ? "day" : "days"} left`;
};

export default function LoanCard({ loan }: { loan: Loan }) {
  const urgent = loan.status === "BORROWED" && loan.daysLeft <= 1;
  return (
    <li className="borrowed-book w-full xs:w-56">
      <Link href={`/books/${loan.bookId}`} className="flex flex-col items-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <div className="borrowed-book_cover" style={{ backgroundColor: `${loan.coverColor}4d` }}>
          <BookCover variant="medium" coverColor={loan.coverColor} coverImage={loan.coverUrl} />
        </div>
        <p className="book-title w-full text-center">{loan.title}</p>
        <p className="book-genre w-full text-center">{loan.genre}</p>
      </Link>
      <div className="mt-3 flex flex-col items-center gap-2">
        <div className="flex items-center gap-1 text-sm">
          <Image src="/icons/calendar.svg" alt="" width={18} height={18} className="object-contain" />
          <span className={loan.isOverdue ? "font-semibold text-red-400" : urgent ? "font-semibold text-light-200" : "text-light-100"}>
            {dueText(loan)}
          </span>
        </div>
        {loan.status === "BORROWED" && <p className="text-xs text-light-500">Due {formatDate(loan.dueDate)}</p>}
        {loan.isOverdue && <Badge tone="red">Overdue</Badge>}
      </div>
    </li>
  );
}
