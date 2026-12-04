import type { Metadata } from "next";
import { headers } from "next/headers";
import SignInForm from "@/components/auth/SignInForm";
import { one } from "@/lib/search-params";
import { safeRedirectPath } from "@/lib/redirects";
import { redirectIfSignedIn } from "@/platform/auth/guest";

export const metadata: Metadata = { title: "Sign in" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const Page = async ({ searchParams }: Props) => {
  const raw = await searchParams;
  const host = (await headers()).get("host");
  const redirectTo = safeRedirectPath(one(raw.callbackUrl), host);

  await redirectIfSignedIn(redirectTo ?? "/");
  // Someone sent here from a registration link should get back to registering.
  const signUpHref = redirectTo?.startsWith("/join/") ? redirectTo : undefined;
  return (
    <>
      {one(raw.reset) === "1" && <p role="status" className="mb-4 rounded-md border border-primary p-3 text-sm text-light-100">Your password has been saved. Sign in with it.</p>}
      <SignInForm redirectTo={redirectTo} signUpHref={signUpHref} />
    </>
  );
};
export default Page;
