import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { myChildren } from "@/modules/guardians/service";
import { GUARDIAN_RELATIONSHIP_LABEL } from "@/lib/validations";

export const metadata: Metadata = { title: "My family" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const kids = await inTenant(ctx, (tx) => myChildren(tx, ctx.institutionId, ctx.membershipId));
  return (
    <section aria-labelledby="family">
      <h1 id="family" className="font-bebas-neue text-4xl text-light-100">My family</h1>
      {kids.length === 0 ? (
        <p className="mt-6 text-light-100">No students are linked to your account. Ask the school office to link you to your child.</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kids.map((k) => (
            <li key={k.linkId} className="rounded-2xl bg-dark-300 p-5 text-light-100">
              <p className="text-lg font-semibold text-white">{k.name}</p>
              <p className="text-sm text-light-500">ID {k.memberNumber} · You: {GUARDIAN_RELATIONSHIP_LABEL[k.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABEL] ?? k.relationship}</p>
              <p className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
                <Link href={`/family/${k.membershipId}`} className="text-primary hover:underline" aria-label={`Overview for ${k.name}`}>Overview</Link>
                <Link href={`/family/${k.membershipId}/report`} className="text-primary hover:underline" aria-label={`Report card for ${k.name}`}>Report card</Link>
                <Link href={`/family/${k.membershipId}/fees`} className="text-primary hover:underline" aria-label={`Fees for ${k.name}`}>Fees</Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
export default Page;
