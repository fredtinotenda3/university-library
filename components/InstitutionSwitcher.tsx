import { redirect } from "next/navigation";
import type { AuthContext } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { listMyInstitutions } from "@/modules/members/service";
import { switchInstitutionAction } from "@/modules/members/actions";
import { cn } from "@/lib/utils";

async function switchTo(formData: FormData) {
  "use server";
  const result = await switchInstitutionAction({ institutionId: String(formData.get("institutionId") ?? "") });
  if (result.success) redirect("/");
}

/**
 * Lets a person who belongs to several institutions move between them. Renders
 * nothing for everyone else. Works without JavaScript (plain form + button).
 */
export default async function InstitutionSwitcher({
  ctx,
  tone = "dark",
}: {
  ctx: AuthContext;
  tone?: "dark" | "light";
}) {
  const mine = await inTenant(ctx, (tx) => listMyInstitutions(tx, ctx.userId));
  if (mine.length < 2) return null;

  return (
    <form action={switchTo} className="flex items-center gap-2">
      <label htmlFor={`switch-${tone}`} className="sr-only">
        Switch institution
      </label>
      <select
        id={`switch-${tone}`}
        name="institutionId"
        defaultValue={ctx.institutionId}
        className={cn(
          "max-w-[12rem] truncate rounded-md border px-2 py-1.5 text-sm",
          tone === "dark" ? "border-dark-600 bg-dark-300 text-light-100" : "border-light-400 bg-white text-dark-400",
        )}
      >
        {mine.map((m) => (
          <option key={m.institutionId} value={m.institutionId}>
            {m.name}
            {m.status === "PENDING" ? " (pending)" : ""}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className={cn(
          "rounded-md px-3 py-1.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2",
          tone === "dark" ? "bg-primary text-dark-100 focus-visible:outline-primary" : "bg-primary-admin text-white focus-visible:outline-primary-admin",
        )}
      >
        Switch
      </button>
    </form>
  );
}
