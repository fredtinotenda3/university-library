import type { Metadata } from "next";
import BookList from "@/components/BookList";
import Pagination from "@/components/Pagination";
import { requireContext } from "@/platform/auth/context";
import { listBooks, listGenres } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";
import { one, pageParam } from "@/lib/search-params";

export const metadata: Metadata = { title: "Library" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const LibraryPage = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const q = one(raw.q)?.slice(0, 100);
  const genre = one(raw.genre)?.slice(0, 50);
  const availableOnly = one(raw.available) === "1";
  const page = pageParam(raw);

  const ctx = await requireContext();
  const [result, genres] = await inTenant(ctx, (tx) =>
    Promise.all([listBooks(tx, { q, genre, availableOnly, page }), listGenres(tx)]),
  );

  const params = { q, genre, available: availableOnly ? "1" : undefined };
  const filtered = Boolean(q || genre || availableOnly);

  return (
    <>
      <section className="library">
        <p className="library-subtitle">{ctx.institutionName}</p>
        <h1 className="library-title">Find your next book</h1>
      </section>

      {/* A plain GET form: works without JavaScript and keeps URLs shareable. */}
      <form method="get" action="/library" role="search" className="mt-10 flex flex-col gap-4 rounded-2xl bg-dark-300 p-5 md:flex-row md:items-end">
        <div className="flex-1">
          <label htmlFor="q" className="mb-1 block text-sm font-medium text-light-100">Title, author or subject</label>
          <input id="q" name="q" type="search" defaultValue={q} maxLength={100} placeholder="e.g. Achebe, Mathematics, Physics"
            className="min-h-12 w-full rounded-md bg-dark-100 px-4 text-white placeholder:text-light-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" />
        </div>
        <div>
          <label htmlFor="genre" className="mb-1 block text-sm font-medium text-light-100">Category</label>
          <select id="genre" name="genre" defaultValue={genre ?? ""}
            className="min-h-12 w-full rounded-md bg-dark-100 px-3 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary md:w-56">
            <option value="">All categories</option>
            {genres.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <label className="flex min-h-12 items-center gap-2 text-light-100">
          <input type="checkbox" name="available" value="1" defaultChecked={availableOnly} className="size-5 accent-primary" />
          Available now
        </label>
        <button type="submit" className="min-h-12 rounded-md bg-primary px-6 font-bold text-dark-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
          Search
        </button>
      </form>

      <p className="mt-6 text-light-100" role="status">
        {result.total} {result.total === 1 ? "book" : "books"}{filtered ? " match your search" : " in the catalogue"}
      </p>

      <BookList
        title={filtered ? "Results" : "All books"}
        books={result.items}
        containerClassName="mt-6"
        emptyMessage={filtered ? "No books match. Try fewer words or clear the filters." : "No books have been added yet."}
      />

      <Pagination basePath="/library" params={params} page={result.page} pageCount={result.pageCount} total={result.total} />
    </>
  );
};

export default LibraryPage;
