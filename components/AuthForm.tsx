"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { DefaultValues, FieldValues, Path, SubmitHandler, useForm, UseFormReturn } from "react-hook-form";
import { ZodType } from "zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { FIELD_AUTOCOMPLETE, FIELD_NAMES, FIELD_TYPES } from "@/constants";
import FileUpload from "@/components/FileUpload";
import { toast } from "@/hooks/use-toast";

interface Props<T extends FieldValues> {
  schema: ZodType<T>;
  defaultValues: T;
  onSubmit: (data: T) => Promise<{ success: boolean; error?: string }>;
  type: "SIGN_IN" | "SIGN_UP";
  /** Shown in the sign-up heading when registering into a specific institution. */
  institutionName?: string;
  /** Where to go after success (a validated same-site path). */
  redirectTo?: string;
  signInHref?: string;
  signUpHref?: string;
  /** Sign-in only: where "Forgot password?" leads. */
  forgotHref?: string;
}

const AuthForm = <T extends FieldValues>({ type, schema, defaultValues, onSubmit, institutionName, redirectTo, signInHref, signUpHref, forgotHref }: Props<T>) => {
  const router = useRouter();
  const isSignIn = type === "SIGN_IN";

  const form: UseFormReturn<T> = useForm({
    resolver: zodResolver(schema),
    defaultValues: defaultValues as DefaultValues<T>,
  });
  const submitting = form.formState.isSubmitting;

  const handleSubmit: SubmitHandler<T> = async (data) => {
    const result = await onSubmit(data);
    if (result.success) {
      router.push(redirectTo ?? "/");
      router.refresh();
    } else {
      toast({
        title: isSignIn ? "Could not sign you in" : "Could not create your account",
        description: result.error ?? "Something went wrong.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-white">
        {isSignIn ? "Welcome back" : institutionName ? `Join ${institutionName}` : "Create your library account"}
      </h1>
      <p className="text-light-100">
        {isSignIn
          ? "Sign in to browse the catalogue and manage your loans."
          : "Enter your details and upload your ID. A librarian will verify it, then you can borrow books."}
      </p>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(handleSubmit)} className="w-full space-y-6" noValidate>
          {Object.keys(defaultValues).map((name) => (
            <FormField
              key={name}
              control={form.control}
              name={name as Path<T>}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{FIELD_NAMES[field.name as keyof typeof FIELD_NAMES]}</FormLabel>
                  <FormControl>
                    {field.name === "idDocumentPath" ? (
                      <FileUpload
                        type="image"
                        accept="image/*"
                        placeholder="Upload a photo of your ID card"
                        folder="/ids"
                        variant="dark"
                        isPrivateFile
                        onFileChange={field.onChange}
                      />
                    ) : (
                      <Input
                        required
                        type={FIELD_TYPES[field.name as keyof typeof FIELD_TYPES]}
                        autoComplete={
                          field.name === "password" && isSignIn
                            ? "current-password"
                            : (FIELD_AUTOCOMPLETE[field.name as keyof typeof FIELD_AUTOCOMPLETE] ?? "off")
                        }
                        {...field}
                        className="form-input"
                      />
                    )}
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}

          {isSignIn && forgotHref && (
            <p className="text-right text-sm"><Link href={forgotHref} className="font-semibold text-primary">Forgot password?</Link></p>
          )}

          <Button type="submit" className="form-btn" disabled={submitting} aria-busy={submitting}>
            {submitting ? (isSignIn ? "Signing in…" : "Creating account…") : isSignIn ? "Sign in" : "Create account"}
          </Button>
        </form>
      </Form>

      <p className="text-center text-base font-medium">
        {isSignIn ? "New here? " : "Already registered? "}
        <Link href={isSignIn ? (signUpHref ?? "/sign-up") : (signInHref ?? "/sign-in")} className="font-bold text-primary">
          {isSignIn ? "Create an account" : "Sign in"}
        </Link>
      </p>
    </div>
  );
};
export default AuthForm;
