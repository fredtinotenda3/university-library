import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import Pagination from "@/components/Pagination";
import { ReviewButtons } from "@/components/admin/ActionButtons";
import { requirePagePermission } from "@/platform/auth/context";
import { listMembers } from "@/modules/members/service";
import { inTenant } from "@/modules/library/queries";
import { pageParam } from "@/lib/search-params";
import { signedFileUrl } from "@/platform/files/imagekit";
import { formatDate } from "@/platform/time";

export const metadata: Metadata = { title: "Account requests · Admin" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const safeSignedUrl = (path: string | null) => {
  if (!path) return null;
  try {
    return signedFileUrl(path, 300);
  } catch (error) {
    console.error("[imagekit] could not sign ID document URL", error);
    return null;
  }
};

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const ctx = await requirePagePermission("members:review", "/admin");
  const result = await inTenant(ctx, (tx) => listMembers(tx, { status: "PENDING", page: pageParam(raw), pageSize: 12 }));

  return (
    <>
      <Header title="Account requests" subtitle="Check each ID against the details entered, then approve or reject" />
      <section className="w-full rounded-2xl bg-white p-7" aria-labelledby="pending">
        <h2 id="pending" className="sr-only">Pending requests</h2>
        {result.items.length === 0 ? (
          <p className="py-12 text-center text-light-500">All caught up. There are no registrations waiting for review.</p>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {result.items.map((m) => {
              const url = safeSignedUrl(m.idDocumentPath);
              return (
                <li key={m.membershipId} className="flex flex-col gap-4 rounded-xl border border-light-400 bg-light-600 p-5">
                  <div>
                    <p className="text-lg font-semibold text-dark-400">{m.fullName}</p>
                    <p className="text-sm text-light-500">{m.email}</p>
                    <p className="mt-2 text-sm text-dark-400">ID number <strong>{m.memberNumber}</strong></p>
                    <p className="text-xs text-light-500">Registered {formatDate(m.createdAt.toISOString().slice(0, 10))}</p>
                  </div>
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" className="w-fit font-semibold text-primary-admin hover:underline">
                      View ID card (opens in a new tab, link expires in 5 minutes)
                    </a>
                  ) : (
                    <p className="text-sm text-red-800">ID card is unavailable.</p>
                  )}
                  <ReviewButtons membershipId={m.membershipId} name={m.fullName} />
                </li>
              );
            })}
          </ul>
        )}
        <Pagination theme="light" basePath="/admin/account-requests" params={{}} page={result.page} pageCount={result.pageCount} total={result.total} />
      </section>
    </>
  );
};
export default Page;
