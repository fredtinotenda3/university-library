"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { bookSchema, uuidSchema } from "@/lib/validations";
import {
  borrowBook,
  createBook,
  returnBook,
  updateBook,
} from "@/modules/library/service";

export async function borrowBookAction(bookId: string) {
  return runAction("library:borrow", async (ctx) => {
    const id = uuidSchema.parse(bookId);
    const result = await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        borrowBook(tx, {
          institutionId: ctx.institutionId,
          userId: ctx.userId,
          bookId: id,
        }),
    );
    revalidatePath(`/books/${id}`);
    revalidatePath("/library");
    revalidatePath("/my-profile");
    return result;
  });
}

export async function returnLoanAction(recordId: string) {
  return runAction("loans:manage", async (ctx) => {
    const id = uuidSchema.parse(recordId);
    await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        returnBook(tx, {
          institutionId: ctx.institutionId,
          recordId: id,
          actorUserId: ctx.userId,
          timezone: ctx.timezone,
        }),
    );
    revalidatePath("/admin/borrow-records");
    revalidatePath("/admin");
    revalidatePath("/library");
  });
}

export async function createBookAction(values: unknown) {
  return runAction("books:manage", async (ctx) => {
    const input = bookSchema.parse(values);
    const book = await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        createBook(tx, {
          institutionId: ctx.institutionId,
          actorUserId: ctx.userId,
          input,
        }),
    );
    revalidatePath("/admin/books");
    revalidatePath("/library");
    revalidatePath("/");
    return { id: book.id };
  });
}

export async function updateBookAction(bookId: string, values: unknown) {
  return runAction("books:manage", async (ctx) => {
    const id = uuidSchema.parse(bookId);
    const input = bookSchema.parse(values);
    await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        updateBook(tx, {
          institutionId: ctx.institutionId,
          actorUserId: ctx.userId,
          bookId: id,
          input,
        }),
    );
    revalidatePath("/admin/books");
    revalidatePath(`/books/${id}`);
    revalidatePath("/library");
    return { id };
  });
}
