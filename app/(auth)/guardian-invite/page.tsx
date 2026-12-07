import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import AcceptInvite from "@/components/auth/AcceptInvite";
import { one } from "@/lib/search-params";
import { acceptInviteSchema, GUARDIAN_RELATIONSHIP_LABEL } from "@/lib/validations";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { previewInvite } from "@/modules/guardians/invites";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Problem = ({ title, body }: { title: string; body: string }) => (
  <div className="flex flex-col gap-4" role="alert">
    <h1 className="text-2xl font-semibold text-white">{title}</h1>
    <p className="text-light-100">{body}</p>
    <Link href="/" className="font-bold text-primary">Go to the home page</Link>
  </div>
);

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const parsed = acceptInviteSchema.safeParse({ institutionId: one(raw.i), token: one(raw.token) });
  if (!parsed.success) return <Problem title="This link is not valid" body="Ask the school to send the invitation again." />;
  const { institutionId, token } = parsed.data;

  const userId = (await auth())?.user?.id;
  if (!userId) redirect(`/sign-in?callbackUrl=${encodeURIComponent(`/guardian-invite?i=${institutionId}&token=${token}`)}`);

  const preview = await withTenant(getDb(), { institutionId, userId }, (tx) => previewInvite(tx, userId, token));
  if (preview.state === "invalid") return <Problem title="This invitation has expired" body="It is invalid, was already used, or is too old. Ask the school to send a new one." />;
  if (preview.state === "wrong_account") return <Problem title="Wrong account" body="This invitation was sent to a different e-mail address. Sign out and sign in with the address it was sent to." />;

  const rel = GUARDIAN_RELATIONSHIP_LABEL[preview.relationship as keyof typeof GUARDIAN_RELATIONSHIP_LABEL] ?? preview.relationship;
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold text-white">Follow {preview.studentName}</h1>
      <p className="text-light-100">You have been invited as {preview.studentName}&apos;s {rel.toLowerCase()}. After you accept you will see their published results, attendance, timetable and fees. You can be removed by the school at any time.</p>
      <AcceptInvite institutionId={institutionId} token={token} />
    </div>
  );
};
export default Page;
