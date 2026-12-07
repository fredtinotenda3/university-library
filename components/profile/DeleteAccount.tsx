"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteAccountAction, signOutAfterDeletionAction } from "@/modules/privacy/actions";

const label = "mb-1 block text-sm font-medium text-light-100";

export default function DeleteAccount() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <details className="mt-4 rounded-lg border border-red-400/60 p-4">
      <summary className="cursor-pointer font-semibold text-red-300">Delete my account…</summary>
      <p className="mt-3 text-sm text-light-100">
        This removes your identifiers at every institution you belong to and makes your account unusable. It cannot be undone. It is refused while you owe fees, have unreturned books, teach a class, or are the only administrator somewhere.
      </p>
      <form
        className="mt-4 grid max-w-sm gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (!window.confirm("Delete your account permanently?")) return;
          setError(null);
          start(async () => {
            const res = await deleteAccountAction({ password: String(f.get("password") ?? ""), confirm: String(f.get("confirm") ?? "") });
            if (res.success) await signOutAfterDeletionAction();
            else setError(res.error);
          });
        }}
      >
        <div>
          <label htmlFor="del-password" className={label}>Your password</label>
          <Input id="del-password" name="password" type="password" autoComplete="current-password" required maxLength={72} className="form-input" />
        </div>
        <div>
          <label htmlFor="del-confirm" className={label}>Type DELETE to confirm</label>
          <Input id="del-confirm" name="confirm" autoComplete="off" required className="form-input" />
        </div>
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <Button type="submit" variant="outline" className="w-fit border-red-400 text-red-300" disabled={pending} aria-busy={pending}>{pending ? "Deleting…" : "Delete my account"}</Button>
      </form>
    </details>
  );
}
