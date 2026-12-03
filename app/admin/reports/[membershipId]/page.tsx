import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import PrintButton from "@/components/PrintButton";
import ReportCard from "@/components/ReportCard";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { studentReportCard } from "@/modules/academics/report-card";
import { DomainError } from "@/platform/errors";
import { todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "Report card · Admin" };
type Props = { params: Promise<{ membershipId: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).membershipId);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("academics:manage", "/admin");
  let data;
  try {
    data = await inTenant(ctx, (tx) => studentReportCard(tx, ctx.institutionId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href="/admin/classes" className="text-sm font-semibold text-primary-admin hover:underline">← Classes</Link>
        <PrintButton className="rounded-md bg-primary-admin px-4 py-2 text-sm font-semibold text-white print:hidden" />
      </div>
      <ReportCard data={data} generatedOn={todayIn(ctx.timezone)} />
    </>
  );
};
export default Page;
