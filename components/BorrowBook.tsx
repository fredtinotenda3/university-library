"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { borrowBookAction } from "@/modules/library/actions";
import type { BorrowState } from "@/modules/library/borrow-state";

interface Props {
  bookId: string;
  state: BorrowState;
  /** Pre-formatted on the server so server and client never disagree about the date. */
  dueDateLabel?: string;
}

const MESSAGES = (s: BorrowState, due?: string): string | null => {
  switch (s.kind) {
    case "ready": return null;
    case "unavailable": return "All copies are on loan right now. Check back soon.";
    case "pending": return "Your account is awaiting approval. You can borrow as soon as a librarian approves it.";
    case "rejected": return "Your registration was not approved. Please contact the library desk.";
    case "on-loan": return `You have this book. Please return it by ${due ?? s.dueDate}.`;
    case "limit": return `You have reached the limit of ${s.max} books on loan. Return one to borrow another.`;
    case "overdue": return "You have an overdue book. Please return it before borrowing more.";
  }
};

const BorrowBook = ({ bookId, state, dueDateLabel }: Props) => {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [announce, setAnnounce] = useState("");

  const message = MESSAGES(state, dueDateLabel);
  if (message) {
    return (
      <p role="status" className="mt-4 max-w-xl rounded-xl border border-dark-600 bg-dark-300 px-5 py-4 text-base text-light-100">
        {message}
      </p>
    );
  }

  const borrow = () =>
    start(async () => {
      const res = await borrowBookAction(bookId);
      if (res.success) {
        setAnnounce(`Borrowed. Due ${res.data.dueDate}.`);
        toast({ title: "Book borrowed", description: `Please return it by ${res.data.dueDate}.` });
        router.refresh();
      } else {
        setAnnounce(res.error);
        toast({ title: "Could not borrow", description: res.error, variant: "destructive" });
        router.refresh(); // state may have changed under us (someone took the last copy)
      }
    });

  return (
    <>
      <Button className="book-overview_btn" onClick={borrow} disabled={pending} aria-busy={pending}>
        <Image src="/icons/book.svg" alt="" width={20} height={20} />
        <span className="font-bebas-neue text-xl text-dark-100">{pending ? "Borrowing…" : "Borrow book"}</span>
      </Button>
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
    </>
  );
};
export default BorrowBook;
