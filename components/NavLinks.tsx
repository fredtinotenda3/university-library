"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string };

/**
 * Main navigation. From the xl breakpoint it is one row of links; below that it collapses into a menu button that
 * opens a full-width, finger-sized list (phones and tablets). The menu closes on navigation and on Escape.
 */
export default function NavLinks({ links }: { links: readonly NavItem[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
  const current = links.find((l) => isActive(l.href))?.label;

  return (
    <>
      {/* Wide screens */}
      <ul className="hidden flex-wrap items-center justify-center gap-1 xl:flex">
        {links.map(({ href, label }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                isActive(href) ? "bg-white/10 text-primary" : "text-light-100 hover:bg-white/5 hover:text-white",
              )}
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>

      {/* Phones and tablets */}
      <div className="xl:hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 rounded-md border border-dark-600 bg-dark-300 px-3 py-2 text-sm font-medium text-light-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
          <span>{open ? "Close" : (current ?? "Menu")}</span>
        </button>

        {open && (
          <nav id="mobile-nav" aria-label="Main" className="absolute inset-x-0 top-full z-50 mt-2 rounded-xl border border-dark-600 bg-dark-300 p-2 shadow-2xl">
            <ul className="grid grid-cols-1 gap-1 xs:grid-cols-2">
              {links.map(({ href, label }) => (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={isActive(href) ? "page" : undefined}
                    className={cn(
                      "block rounded-lg px-4 py-3 text-base font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                      isActive(href) ? "bg-white/10 text-primary" : "text-light-100 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </>
  );
}
