"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { returnLoanAction } from "@/modules/library/actions";
import { changeRoleAction, reviewMembershipAction } from "@/modules/members/actions";

export function ReviewButtons({ membershipId, name }: { membershipId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"APPROVED" | "REJECTED" | null>(null);

  const decide = (decision: "APPROVED" | "REJECTED") => {
    if (decision === "REJECTED" && !window.confirm(`Reject ${name}'s registration?`)) return;
    setBusy(decision);
    start(async () => {
      const res = await reviewMembershipAction({ membershipId, decision });
      setBusy(null);
      if (res.success) {
        toast({ title: decision === "APPROVED" ? "Approved" : "Rejected", description: `${name} has been notified.` });
      } else {
        toast({ title: "Could not save", description: res.error, variant: "destructive" });
      }
      router.refresh();
    });
  };

  return (
    <div className="flex gap-2">
      <Button size="sm" className="bg-green-800 text-white hover:bg-green-800/90" disabled={pending} onClick={() => decide("APPROVED")} aria-label={`Approve ${name}`}>
        {busy === "APPROVED" ? "Approving…" : "Approve"}
      </Button>
      <Button size="sm" variant="outline" className="border-red-800 text-red-800" disabled={pending} onClick={() => decide("REJECTED")} aria-label={`Reject ${name}`}>
        {busy === "REJECTED" ? "Rejecting…" : "Reject"}
      </Button>
    </div>
  );
}

export function ReturnButton({ recordId, title }: { recordId: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      className="bg-primary-admin text-white"
      disabled={pending}
      aria-label={`Mark "${title}" as returned`}
      onClick={() =>
        start(async () => {
          const res = await returnLoanAction(recordId);
          if (res.success) toast({ title: "Marked as returned", description: title });
          else toast({ title: "Could not save", description: res.error, variant: "destructive" });
          router.refresh();
        })
      }
    >
      {pending ? "Saving…" : "Mark returned"}
    </Button>
  );
}

export function RoleSelect({ membershipId, role, name, disabled }: { membershipId: string; role: string; name: string; disabled?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={`Role for ${name}`}
      defaultValue={role}
      disabled={disabled || pending}
      className="min-h-9 rounded-md border border-gray-100 bg-white px-2 text-sm text-dark-400 disabled:opacity-60"
      onChange={(e) => {
        const next = e.target.value;
        start(async () => {
          const res = await changeRoleAction({ membershipId, role: next });
          if (res.success) toast({ title: "Role updated", description: `${name} is now ${next.toLowerCase()}.` });
          else toast({ title: "Could not change role", description: res.error, variant: "destructive" });
          router.refresh();
        });
      }}
    >
      <option value="MEMBER">Member</option>
      <option value="TEACHER">Teacher</option>
      <option value="LIBRARIAN">Librarian</option>
      <option value="BURSAR">Bursar</option>
      <option value="ADMIN">Administrator</option>
    </select>
  );
}
