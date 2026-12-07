import type { Metadata } from "next";
import Link from "next/link";
import { ResetPasswordForm } from "@/components/auth/PasswordForms";
import { one } from "@/lib/search-params";
import { getDb } from "@/platform/db/client";
import { peekToken } from "@/platform/auth/tokens";
import { safeRedirectPath } from "@/lib/redirects";

export const metadata: Metadata = { title: "Choose a password", robots: { index: false } };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const token = one(raw.token) ?? "";
  // After choosing a password, an invited parent carries on to the invitation they were sent.
  const nextPath = safeRedirectPath(one(raw.next));
  const next = nextPath?.startsWith("/guardian-invite?") ? nextPath : undefined;
  const found = await peekToken(getDb(), token);
  if (!found) {
    return (
      <div className="flex flex-col gap-4" role="alert">
        <h1 className="text-2xl font-semibold text-white">This link has expired</h1>
        <p className="text-light-100">The link is invalid, has already been used, or is too old. Ask for a new one.</p>
        <Link href="/forgot-password" className="font-bold text-primary">Send me a new link</Link>
      </div>
    );
  }
  return <ResetPasswordForm token={token} invite={found.purpose === "INVITE"} next={next} />;
};
export default Page;
