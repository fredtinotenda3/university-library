"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="root-container items-center justify-center text-center" role="alert">
      <h1 className="font-bebas-neue text-5xl text-light-100">Something went wrong</h1>
      <p className="mt-4 max-w-md text-light-100">
        We hit an unexpected problem. Please try again. If it keeps happening, quote reference{" "}
        <code className="text-primary">{error.digest ?? "n/a"}</code> to the library desk.
      </p>
      <button onClick={reset} className="mt-8 min-h-12 rounded-md bg-primary px-6 font-bold text-dark-100">Try again</button>
    </main>
  );
}
