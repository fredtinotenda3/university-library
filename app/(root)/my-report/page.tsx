import type { Metadata } from "next";
import Link from "next/link";
import PrintButton from "@/components/PrintButton";
import ReportCard from "@/components/ReportCard";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { studentReportCard } from "@/modules/academics/report-card";
import { todayIn } from "@/platform/time";

export const metadata: Metadata = { title: "My report card" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const data = await inTenant(ctx, (tx) => studentReportCard(tx, ctx.institutionId, ctx.membershipId));
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href="/my-grades" className="text-sm font-semibold text-primary hover:underline">← My grades</Link>
        <PrintButton />
      </div>
      <ReportCard data={data} generatedOn={todayIn(ctx.timezone)} />
    </>
  );
};
export default Page;
