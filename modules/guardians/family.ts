import type { Tx } from "@/platform/db/types";
import { assertGuardianOf } from "@/modules/guardians/service";
import { myClasses } from "@/modules/academics/service";
import { myAttendance } from "@/modules/academics/attendance";
import { myTimetable } from "@/modules/academics/timetable";
import { statement } from "@/modules/fees/service";
import { studentReportCard } from "@/modules/academics/report-card";

/** Every read below first proves the caller is an active guardian of that student. */
export async function childOverview(tx: Tx, institutionId: string, guardianMembershipId: string, studentMembershipId: string) {
  const child = await assertGuardianOf(tx, institutionId, guardianMembershipId, studentMembershipId);
  const { studying } = await myClasses(tx, studentMembershipId);
  const attendance = await myAttendance(tx, studentMembershipId);
  const timetable = (await myTimetable(tx, studentMembershipId)).studying;
  const fees = (await statement(tx, institutionId, studentMembershipId)).balances;
  return {
    child,
    classes: studying.map((c) => ({ ...c, attendance: attendance.get(c.id) ?? null })),
    timetable,
    fees,
  };
}

export async function childReport(tx: Tx, institutionId: string, guardianMembershipId: string, studentMembershipId: string) {
  await assertGuardianOf(tx, institutionId, guardianMembershipId, studentMembershipId);
  return studentReportCard(tx, institutionId, studentMembershipId);
}

export async function childFees(tx: Tx, institutionId: string, guardianMembershipId: string, studentMembershipId: string) {
  const child = await assertGuardianOf(tx, institutionId, guardianMembershipId, studentMembershipId);
  return { child, statement: await statement(tx, institutionId, studentMembershipId) };
}
