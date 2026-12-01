import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { institutions } from "@/database/schema";
import JoinExistingForm from "@/components/auth/JoinExistingForm";
import SignUpForm from "@/components/auth/SignUpForm";
import { institutionSlugSchema } from "@/lib/validations";
import { getAuthContext } from "@/platform/auth/context";
import { getDb } from "@/platform/db/client";
import { inTenant } from "@/modules/library/queries";
import { listMyInstitutions } from "@/modules/members/service";
import { switchInstitutionAction } from "@/modules/members/actions";

export const metadata: Metadata = { title: "Register" };
type Props = { params: Promise<{ slug: string }> };

async function switchAndGo(formData: FormData) {
  "use server";
  const result = await switchInstitutionAction({ institutionId: String(formData.get("institutionId") ?? "") });
  if (result.success) redirect("/");
}

const Page = async ({ params }: Props) => {
  const parsed = institutionSlugSchema.safeParse((await params).slug);
  if (!parsed.success) notFound();
  const slug = parsed.data;

  const [inst] = await getDb()
    .select({ id: institutions.id, name: institutions.name, isActive: institutions.isActive })
    .from(institutions)
    .where(eq(institutions.slug, slug))
    .limit(1);
  // Same response for "unknown" and "closed": the link does not confirm which.
  if (!inst?.isActive) notFound();

  const ctx = await getAuthContext();

  // New person: register. Existing account: sign in first, then come back here.
  if (!ctx) {
    return <SignUpForm slug={slug} institutionName={inst.name} signInHref={`/sign-in?callbackUrl=${encodeURIComponent(`/join/${slug}`)}`} />;
  }

  const mine = await inTenant(ctx, (tx) => listMyInstitutions(tx, ctx.userId));
  const existing = mine.find((m) => m.institutionId === inst.id);

  if (!existing) return <JoinExistingForm slug={slug} institutionName={inst.name} />;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-white">You are already in {inst.name}</h1>
      <p className="text-light-100">
        {existing.status === "PENDING"
          ? "Your request is waiting for staff to verify your ID."
          : "Your membership is active."}
      </p>
      {existing.institutionId === ctx.institutionId ? (
        <Link href="/" className="form-btn inline-flex items-center justify-center rounded-md">Go to the library</Link>
      ) : (
        <form action={switchAndGo}>
          <input type="hidden" name="institutionId" value={existing.institutionId} />
          <button type="submit" className="form-btn w-full rounded-md">Switch to {inst.name}</button>
        </form>
      )}
    </div>
  );
};
export default Page;
