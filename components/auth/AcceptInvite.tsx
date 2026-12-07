"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { acceptGuardianInviteAction } from "@/modules/guardians/actions";

export default function AcceptInvite({ institutionId, token }: { institutionId: string; token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-4">
      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      <Button
        className="form-btn"
        disabled={pending}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await acceptGuardianInviteAction({ institutionId, token });
            if (res.success) router.push("/family");
            else setError(res.error);
          })
        }
      >
        {pending ? "Accepting…" : "Accept the invitation"}
      </Button>
    </div>
  );
}
