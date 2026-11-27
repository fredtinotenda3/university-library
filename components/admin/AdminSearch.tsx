/** Server-rendered GET search form shared by admin lists. */
export default function AdminSearch({
  action, q, placeholder, hidden = {},
}: {
  action: string;
  q?: string;
  placeholder: string;
  hidden?: Record<string, string | undefined>;
}) {
  return (
    <form method="get" action={action} role="search" className="flex w-full max-w-xl gap-2">
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <label htmlFor="admin-q" className="sr-only">Search</label>
      <input
        id="admin-q" name="q" type="search" defaultValue={q} maxLength={100} placeholder={placeholder}
        className="min-h-11 w-full rounded-md border border-gray-100 bg-light-600 px-4 text-dark-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-admin"
      />
      <button type="submit" className="min-h-11 rounded-md bg-primary-admin px-5 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-admin">
        Search
      </button>
    </form>
  );
}
