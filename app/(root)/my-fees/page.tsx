import type { Metadata } from "next";
import FeeStatement from "@/components/FeeStatement";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { statement } from "@/modules/fees/service";

export const metadata: Metadata = { title: "My fees" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const data = await inTenant(ctx, (tx) => statement(tx, ctx.institutionId, ctx.membershipId));
  return (
    <section aria-labelledby="fees">
      <h1 id="fees" className="font-bebas-neue text-4xl text-light-100">My fees</h1>
      <p className="mb-6 mt-1 text-sm text-light-500">Fees are paid at the bursar&rsquo;s office. Ask there for a receipt.</p>
      <FeeStatement data={data} />
    </section>
  );
};
export default Page;
