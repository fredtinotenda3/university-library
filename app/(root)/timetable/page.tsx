import type { Metadata } from "next";
import TimetableList from "@/components/TimetableList";
import { requirePagePermission } from "@/platform/auth/context";
import { inTenant } from "@/modules/library/queries";
import { myTimetable } from "@/modules/academics/timetable";

export const metadata: Metadata = { title: "Timetable" };

const Page = async () => {
  const ctx = await requirePagePermission("academics:read", "/");
  const { studying, teaching } = await inTenant(ctx, (tx) => myTimetable(tx, ctx.membershipId));
  return (
    <>
      <section aria-labelledby="week">
        <h1 id="week" className="font-bebas-neue text-4xl text-light-100">My timetable</h1>
        <p className="mt-1 text-sm text-light-500">Weekly sessions for the current academic year.</p>
        <TimetableList slots={studying} showTeacher empty="No sessions are scheduled for your classes yet." />
      </section>
      {teaching.length > 0 && (
        <section aria-labelledby="teach" className="mt-12">
          <h2 id="teach" className="font-bebas-neue text-4xl text-light-100">Classes I teach</h2>
          <TimetableList slots={teaching} empty="No sessions are scheduled for your classes yet." />
        </section>
      )}
    </>
  );
};
export default Page;
