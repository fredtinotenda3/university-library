import type { Metadata } from "next";
import SignUpForm from "@/components/auth/SignUpForm";
import { redirectIfSignedIn } from "@/platform/auth/guest";

export const metadata: Metadata = { title: "Create account" };

const Page = async () => {
  await redirectIfSignedIn("/");
  return <SignUpForm />;
};
export default Page;
