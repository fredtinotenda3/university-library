"use client";

import AuthForm from "@/components/AuthForm";
import { signUpSchema } from "@/lib/validations";
import { signUp } from "@/lib/actions/auth";

/** Registers into the institution named by `slug`, or the default one when omitted. */
export default function SignUpForm({
  slug,
  institutionName,
  signInHref,
}: {
  slug?: string;
  institutionName?: string;
  signInHref?: string;
}) {
  return (
    <AuthForm
      type="SIGN_UP"
      institutionName={institutionName}
      schema={signUpSchema}
      defaultValues={{ fullName: "", email: "", memberNumber: "", password: "", idDocumentPath: "" }}
      onSubmit={(values) => signUp(values, slug)}
      signInHref={signInHref}
    />
  );
}
