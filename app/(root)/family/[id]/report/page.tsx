import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/components/PrintButton";
import ReportCard from "@/components/ReportCard";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { childReport } from "@/modules/guardians/family";
import { DomainError } from "@/platform/errors";
import { todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Report card" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("academics:read", "/");
  let data;
  try {
    data = await inTenant(ctx, (tx) => childReport(tx, ctx.institutionId, ctx.membershipId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href={`/family/${id.data}`} className="text-sm font-semibold text-primary hover:underline">← Overview</Link>
        <PrintButton />
      </div>
      <ReportCard data={data} generatedOn={todayIn(ctx.timezone)} />
    </>
  );
};
export default Page;
