import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { myClasses } from "@/modules/academics/service";

export const metadata: Metadata = { title: "Teaching" };

const Page = async () => {
  const ctx = await requirePagePermission("classes:teach", "/");
  const { teaching } = await inTenant(ctx, (tx) => myClasses(tx, ctx.membershipId));

  return (
    <section aria-labelledby="teach">
      <h1 id="teach" className="font-bebas-neue text-4xl text-light-100">Classes I teach</h1>
      {teaching.length === 0 ? (
        <p className="mt-6 text-light-100">No classes are assigned to you yet. An administrator can assign you from the Classes page.</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {teaching.map((c) => (
            <li key={c.id} className="rounded-2xl bg-dark-300 p-5 text-light-100">
              <p className="text-lg font-semibold text-white">{c.name}</p>
              <p className="text-sm text-light-500">{c.yearName}{c.subjectCode ? ` · ${c.subjectCode}` : ""}</p>
              <p className="mt-2 text-sm">{c.enrolled} enrolled</p>
              <Link href={`/teach/classes/${c.id}`} className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-dark-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                Take attendance
              </Link>
              <Link href={`/teach/classes/${c.id}/grades`} className="ml-2 mt-4 inline-block rounded-md bg-dark-100 px-4 py-2 text-sm font-semibold text-light-100 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                Grades
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
export default Page;
