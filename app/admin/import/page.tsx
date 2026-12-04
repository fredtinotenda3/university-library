import type { Metadata } from "next";
import Header from "@/components/admin/Header";
import ImportForm from "@/components/admin/ImportForm";
import { requirePagePermission } from "@/platform/auth/context";

export const metadata: Metadata = { title: "Import members · Admin" };

const Page = async () => {
  await requirePagePermission("members:manage", "/admin");
  return (
    <>
      <Header title="Import members" subtitle="Add many students or staff from a spreadsheet" />
      <section aria-labelledby="how" className="w-full rounded-2xl bg-white p-7">
        <h2 id="how" className="text-xl font-semibold text-dark-400">How it works</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Save your spreadsheet as CSV with the columns full_name, email, member_number and optionally role.</li>
          <li>Check the file. Every line is validated and nothing is saved yet.</li>
          <li>Import. New people get an account and an e-mail to set their own password. People who already have an account are added to this institution. Anyone already a member is left alone.</li>
        </ol>
        <p className="mt-2 text-sm text-slate-600">Imported people are approved straight away. Administrators and librarians cannot be created by import.</p>
        <div className="mt-6"><ImportForm /></div>
      </section>
    </>
  );
};
export default Page;
