/** A native, accessible "Edit" toggle that needs no JavaScript: the form inside only shows when opened. */
export default function Disclosure({ label, children, tone = "light" }: { label: string; children: React.ReactNode; tone?: "light" | "dark" }) {
  return (
    <details className="group/edit inline-block align-top">
      <summary
        className={`inline-flex cursor-pointer list-none items-center rounded-md border px-3 py-1.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-admin [&::-webkit-details-marker]:hidden ${
          tone === "dark" ? "border-dark-600 text-light-100 hover:bg-white/5" : "border-light-400 text-dark-400 hover:bg-light-300"
        }`}
      >
        {label}
      </summary>
      <div className={`mt-3 w-[min(32rem,80vw)] rounded-xl border p-4 text-left ${tone === "dark" ? "border-dark-600 bg-dark-400/60" : "border-light-400 bg-light-300/40"}`}>{children}</div>
    </details>
  );
}
