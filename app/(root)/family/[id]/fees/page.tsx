import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import FeeStatement from "@/components/FeeStatement";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { childFees } from "@/modules/guardians/family";
import { DomainError } from "@/platform/errors";

export const metadata: Metadata = { title: "Fee statement" };
type Props = { params: Promise<{ id: string }> };

const Page = async ({ params }: Props) => {
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const ctx = await requirePagePermission("academics:read", "/");
  let data;
  try {
    data = await inTenant(ctx, (tx) => childFees(tx, ctx.institutionId, ctx.membershipId, id.data));
  } catch (e) {
    if (e instanceof DomainError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  return (
    <section aria-labelledby="fees">
      <p className="mb-4"><Link href={`/family/${id.data}`} className="text-sm font-semibold text-primary hover:underline">← Overview</Link></p>
      <h1 id="fees" className="font-bebas-neue text-4xl text-light-100">Fees: {data.child.name}</h1>
      <p className="mb-6 mt-1 text-sm text-light-500">Fees are paid at the bursar&rsquo;s office. Ask there for a receipt.</p>
      <FeeStatement data={data.statement} />
    </section>
  );
};
export default Page;
