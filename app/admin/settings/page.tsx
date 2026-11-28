import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import SettingsForm from "@/components/admin/forms/SettingsForm";
import { requirePagePermission } from "@/platform/auth/context";
import { getInstitutionSettings } from "@/modules/institutions/service";
import { inTenant } from "@/modules/library/queries";
import { serverEnv } from "@/platform/config/server-env";

export const metadata: Metadata = { title: "Settings · Admin" };

const Page = async () => {
  const ctx = await requirePagePermission("institution:manage", "/admin");
  const s = await inTenant(ctx, (tx) => getInstitutionSettings(tx, ctx.institutionId));

  const zones = Intl.supportedValuesOf("timeZone");
  const timezones = zones.includes(s.timezone) ? zones : [s.timezone, ...zones];
  const base = serverEnv().NEXT_PUBLIC_PROD_API_ENDPOINT?.replace(/\/$/, "") ?? "";
  const joinPath = `/join/${s.slug}`;

  return (
    <>
      <Header title="Settings" subtitle="How your institution's library works" />
      <section className="w-full max-w-3xl rounded-2xl bg-white p-7">
        <SettingsForm
          timezones={timezones}
          initial={{ name: s.name, type: s.type, timezone: s.timezone, loanDays: s.loanDays, maxActiveLoans: s.maxActiveLoans }}
        />
      </section>

      <section className="mt-6 w-full max-w-3xl rounded-2xl bg-white p-7" aria-labelledby="join-heading">
        <h2 id="join-heading" className="text-lg font-semibold text-dark-400">Registration link</h2>
        <p className="mt-1 text-sm text-slate-500">
          Share this link with new students and staff. They register straight into {s.name}.
        </p>
        <p className="mt-4 break-all rounded-lg bg-light-300 px-4 py-3 font-mono text-sm text-dark-400">
          {base}{joinPath}
        </p>
        <p className="mt-2 text-xs text-light-500">The address part (&ldquo;{s.slug}&rdquo;) is fixed. Ask the platform operator if it must change.</p>
      </section>
    </>
  );
};
export default Page;
