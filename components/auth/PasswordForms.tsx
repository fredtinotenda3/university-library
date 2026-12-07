"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { completePasswordReset, requestPasswordReset } from "@/lib/actions/password";

const label = "mb-1 block text-sm font-medium text-light-100";

export function ForgotPasswordForm() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <h1 className="text-2xl font-semibold text-white">Check your e-mail</h1>
        <p className="text-light-100">If that address has an account, we have sent a link to choose a new password. It works for one hour.</p>
        <Link href="/sign-in" className="font-bold text-primary">Back to sign in</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-white">Forgot your password?</h1>
      <p className="text-light-100">Enter your e-mail address and we will send you a link to choose a new one.</p>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          const email = String(new FormData(e.currentTarget).get("email") ?? "");
          setError(null);
          start(async () => {
            const res = await requestPasswordReset({ email });
            if (res.success) setSent(true);
            else setError(res.error);
          });
        }}
      >
        <div>
          <label htmlFor="email" className={label}>Email</label>
          <Input id="email" name="email" type="email" autoComplete="email" required className="form-input" />
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <Button type="submit" className="form-btn" disabled={pending} aria-busy={pending}>{pending ? "Sending…" : "Send reset link"}</Button>
      </form>
      <Link href="/sign-in" className="text-center font-bold text-primary">Back to sign in</Link>
    </div>
  );
}

export function ResetPasswordForm({ token, invite, next }: { token: string; invite: boolean; next?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold text-white">{invite ? "Set your password" : "Choose a new password"}</h1>
      <p className="text-light-100">Use at least 8 characters. A passphrase of several words works well.</p>
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setError(null);
          start(async () => {
            const res = await completePasswordReset({ token, password: String(f.get("password") ?? ""), confirm: String(f.get("confirm") ?? "") });
            if (res.success) router.push(next ? `/sign-in?reset=1&callbackUrl=${encodeURIComponent(next)}` : "/sign-in?reset=1");
            else setError(res.error);
          });
        }}
      >
        <div>
          <label htmlFor="password" className={label}>New password</label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className="form-input" />
        </div>
        <div>
          <label htmlFor="confirm" className={label}>Repeat the password</label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className="form-input" />
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <Button type="submit" className="form-btn" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Save password"}</Button>
      </form>
    </div>
  );
}
