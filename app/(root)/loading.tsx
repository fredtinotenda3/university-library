export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse space-y-6">
      <span className="sr-only">Loading…</span>
      <div className="h-12 w-2/3 rounded-lg bg-dark-300" />
      <div className="h-6 w-1/2 rounded-lg bg-dark-300" />
      <div className="flex gap-6 pt-6">
        {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-56 w-40 rounded-lg bg-dark-300" />)}
      </div>
    </div>
  );
}
