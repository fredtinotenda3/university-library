/**
 * Seeds sample books into an institution. Run with: npm run seed
 * Uses the OWNER connection (DATABASE_URL). Safe to re-run: titles that already
 * exist are skipped. Set SEED_INSTITUTION_SLUG to target another institution.
 */
import ImageKit from "imagekit";
import { eq } from "drizzle-orm";
import dummyBooks from "../dummybooks.json";
import { books, institutions } from "../database/schema";
import { withTenant } from "../platform/db/tenant";
import { connect } from "../scripts/db";

const { db, pool } = connect("DATABASE_URL");

const imagekit = new ImageKit({
  publicKey: process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY!,
  urlEndpoint: process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT!,
  privateKey: process.env.IMAGEKIT_PRIVATE_KEY!,
});

const upload = async (url: string, fileName: string, folder: string) => {
  const res = await imagekit.upload({ file: url, fileName, folder });
  return res.filePath;
};

async function seed() {
  const slug = process.env.SEED_INSTITUTION_SLUG ?? "default";
  const [inst] = await db.select().from(institutions).where(eq(institutions.slug, slug)).limit(1);
  if (!inst) throw new Error(`Institution "${slug}" does not exist. Run the migrations first.`);

  const existing = new Set(
    (await withTenant(db, { institutionId: inst.id }, (tx) => tx.select({ t: books.title }).from(books))).map((b) => b.t),
  );

  let added = 0;
  for (const book of dummyBooks) {
    if (existing.has(book.title)) continue;
    const coverUrl = await upload(book.coverUrl, `${book.title}.jpg`, "/books/covers");
    const videoUrl = await upload(book.videoUrl, `${book.title}.mp4`, "/books/videos");
    await withTenant(db, { institutionId: inst.id }, (tx) =>
      tx.insert(books).values({
        institutionId: inst.id,
        title: book.title,
        author: book.author,
        genre: book.genre,
        rating: Math.round(book.rating),
        coverColor: book.coverColor,
        description: book.description,
        totalCopies: book.totalCopies,
        availableCopies: book.totalCopies,
        summary: book.summary,
        coverUrl,
        videoUrl,
      }),
    );
    added++;
    console.log(`+ ${book.title}`);
  }
  console.log(`Done. ${added} book(s) added to "${inst.name}".`);
}

seed()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
