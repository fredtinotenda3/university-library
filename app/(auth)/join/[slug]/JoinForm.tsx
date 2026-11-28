"use client";

import AuthForm from "@/components/AuthForm";
import { signUpSchema } from "@/lib/validations";
import { signUp } from "@/lib/actions/auth";

export default function JoinForm({ slug, institutionName }: { slug: string; institutionName: string }) {
  return (
    <AuthForm
      type="SIGN_UP"
      institutionName={institutionName}
      schema={signUpSchema}
      defaultValues={{ fullName: "", email: "", memberNumber: "", password: "", idDocumentPath: "" }}
      onSubmit={(values) => signUp(values, slug)}
    />
  );
}
