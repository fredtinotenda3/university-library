import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { institutions } from "@/database/schema";
import { institutionSlugSchema } from "@/lib/validations";
import { getDb } from "@/platform/db/client";
import JoinForm from "./JoinForm";

export const metadata: Metadata = { title: "Register" };
type Props = { params: Promise<{ slug: string }> };

const Page = async ({ params }: Props) => {
  const parsed = institutionSlugSchema.safeParse((await params).slug);
  if (!parsed.success) notFound();

  const [inst] = await getDb()
    .select({ name: institutions.name, isActive: institutions.isActive })
    .from(institutions)
    .where(eq(institutions.slug, parsed.data))
    .limit(1);
  // Same response for "unknown" and "closed": the link does not confirm which.
  if (!inst?.isActive) notFound();

  return (
    <>
      <JoinForm slug={parsed.data} institutionName={inst.name} />
      <p className="mt-4 text-center text-sm text-light-100">
        Registering for a different institution? Ask them for their own link, or{" "}
        <Link href="/sign-up" className="font-bold text-primary">use the default registration</Link>.
      </p>
    </>
  );
};
export default Page;
