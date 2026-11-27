import Link from "next/link";

export default function NotFound() {
  return (
    <main className="root-container items-center justify-center text-center">
      <h1 className="font-bebas-neue text-6xl text-light-100">Page not found</h1>
      <p className="mt-4 text-light-100">We could not find what you were looking for.</p>
      <Link href="/library" className="not-found-btn mt-8 inline-flex min-h-12 items-center rounded-md bg-primary px-6 font-bold text-dark-100">
        Back to the library
      </Link>
    </main>
  );
}
