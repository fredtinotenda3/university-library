import Link from "next/link";
import { cn } from "@/lib/utils";

interface Props {
  basePath: string;
  params: Record<string, string | undefined>;
  page: number;
  pageCount: number;
  total: number;
  theme?: "dark" | "light";
}

const href = (basePath: string, params: Props["params"], page: number) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
  if (page > 1) sp.set("page", String(page));
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
};

/** Plain links, so paging works without JavaScript and on very slow connections. */
export default function Pagination({ basePath, params, page, pageCount, total, theme = "dark" }: Props) {
  if (pageCount <= 1) return null;
  const btn = cn(
    "inline-flex min-h-10 items-center rounded-md px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
    theme === "dark" ? "bg-dark-300 text-light-100 hover:bg-dark-600 focus-visible:outline-primary" : "bg-light-300 text-dark-400 hover:bg-light-400 focus-visible:outline-primary-admin",
  );
  const disabled = cn(btn, "pointer-events-none opacity-40");
  return (
    <nav aria-label="Pagination" className="mt-10 flex flex-wrap items-center justify-between gap-3">
      <p className={cn("text-sm", theme === "dark" ? "text-light-100" : "text-light-500")}>
        Page {page} of {pageCount} · {total} {total === 1 ? "result" : "results"}
      </p>
      <div className="flex gap-3">
        {page > 1 ? (
          <Link href={href(basePath, params, page - 1)} className={btn} rel="prev">Previous</Link>
        ) : (
          <span className={disabled} aria-disabled="true">Previous</span>
        )}
        {page < pageCount ? (
          <Link href={href(basePath, params, page + 1)} className={btn} rel="next">Next</Link>
        ) : (
          <span className={disabled} aria-disabled="true">Next</span>
        )}
      </div>
    </nav>
  );
}
