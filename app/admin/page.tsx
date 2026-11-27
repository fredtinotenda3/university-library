import type { Metadata } from "next";
import Link from "next/link";
import Header from "@/components/admin/Header";
import { requirePagePermission } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { dashboardStats } from "@/modules/library/service";
import { inTenant } from "@/modules/library/queries";
import { recentAudit } from "@/platform/audit";

export const metadata: Metadata = { title: "Admin" };

const LABEL: Record<string, string> = {
  "loan.created": "borrowed a book",
  "loan.returned": "recorded a return",
  "book.created": "added a book",
  "book.updated": "edited a book",
  "member.approved": "approved a member",
  "member.rejected": "rejected a member",
  "member.role_changed": "changed a role",
};

const Page = async () => {
  const ctx = await requirePagePermission("admin:access", "/");
  const showAudit = can(ctx.role, ctx.status, "audit:read");
  const { stats, audit } = await inTenant(ctx, async (tx) => ({
    stats: await dashboardStats(tx, ctx.timezone),
    audit: showAudit ? await recentAudit(tx, 8) : [],
  }));

  const cards = [
    { label: "Members", value: stats.members, href: "/admin/users" },
    { label: "Awaiting approval", value: stats.pendingMembers, href: "/admin/account-requests", alert: stats.pendingMembers > 0 },
    { label: "Book titles", value: stats.titles, href: "/admin/books" },
    { label: "Copies available", value: `${stats.availableCopies} / ${stats.copies}`, href: "/admin/books" },
    { label: "Books on loan", value: stats.activeLoans, href: "/admin/borrow-records?filter=active" },
    { label: "Overdue", value: stats.overdueLoans, href: "/admin/borrow-records?filter=overdue", alert: stats.overdueLoans > 0 },
  ];

  return (
    <>
      <Header title="Overview" subtitle={`What is happening at ${ctx.institutionName} today`} />

      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => (
          <li key={c.label} className="stat">
            <Link href={c.href} className="block rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-admin">
              <div className="stat-info">
                <p className="stat-label">{c.label}</p>
                {c.alert && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Needs attention</span>}
              </div>
              <p className="stat-count mt-3">{c.value}</p>
            </Link>
          </li>
        ))}
      </ul>

      {showAudit && (
        <section className="mt-8 rounded-2xl bg-white p-7" aria-labelledby="recent">
          <h2 id="recent" className="text-xl font-semibold">Recent activity</h2>
          {audit.length === 0 ? (
            <p className="mt-4 text-light-500">Nothing yet.</p>
          ) : (
            <ol className="mt-4 divide-y divide-light-400">
              {audit.map((a) => (
                <li key={a.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm text-dark-400">
                  <span><strong>{a.actorName ?? "System"}</strong> {LABEL[a.action] ?? a.action}</span>
                  <time dateTime={a.createdAt.toISOString()} className="text-light-500">
                    {a.createdAt.toLocaleString("en-ZW", { timeZone: ctx.timezone, dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </>
  );
};
export default Page;
