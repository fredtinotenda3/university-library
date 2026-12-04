"use client";

import AuthForm from "@/components/AuthForm";
import { signInSchema } from "@/lib/validations";
import { signInWithCredentials } from "@/lib/actions/auth";

export default function SignInForm({ redirectTo, signUpHref }: { redirectTo?: string; signUpHref?: string }) {
  return (
    <AuthForm
      type="SIGN_IN"
      schema={signInSchema}
      defaultValues={{ email: "", password: "" }}
      onSubmit={signInWithCredentials}
      redirectTo={redirectTo}
      signUpHref={signUpHref}
      forgotHref="/forgot-password"
    />
  );
}
