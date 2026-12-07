import { randomUUID } from "node:crypto";
import { books, institutions, memberships, users } from "@/database/schema";
import type { Database } from "@/platform/db/types";

export async function makeInstitution(
  db: Database,
  slug: string,
  overrides: Partial<typeof institutions.$inferInsert> = {},
) {
  const [inst] = await db
    .insert(institutions)
    .values({ slug, name: slug.toUpperCase(), ...overrides })
    .returning();
  return inst;
}

export async function makePerson(
  db: Database,
  institutionId: string,
  opts: {
    name?: string;
    role?: "MEMBER" | "TEACHER" | "LIBRARIAN" | "BURSAR" | "ADMIN";
    status?: "PENDING" | "APPROVED" | "REJECTED";
    number?: string;
  } = {},
) {
  const id = randomUUID();
  await db.insert(users).values({
    id,
    fullName: opts.name ?? "Test Person",
    email: `${id}@example.test`,
    password: "x",
  });
  const [m] = await db
    .insert(memberships)
    .values({
      userId: id,
      institutionId,
      role: opts.role ?? "MEMBER",
      status: opts.status ?? "APPROVED",
      memberNumber: opts.number ?? id.slice(0, 8),
    })
    .returning();
  return { userId: id, membershipId: m.id };
}

export async function makeBook(
  db: Database,
  institutionId: string,
  overrides: Partial<typeof books.$inferInsert> = {},
) {
  const total = overrides.totalCopies ?? 1;
  const [b] = await db
    .insert(books)
    .values({
      institutionId,
      title: "Things Fall Apart",
      author: "Chinua Achebe",
      genre: "Fiction",
      rating: 5,
      coverUrl: "/c.jpg",
      coverColor: "#112233",
      description: "A classic of African literature.",
      videoUrl: "/v.mp4",
      summary: "A summary that is long enough.",
      totalCopies: total,
      availableCopies: total,
      ...overrides,
    })
    .returning();
  return b;
}
