import { and, eq } from "drizzle-orm";
import { institutions, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { myAttendance, type Tally } from "@/modules/academics/attendance";
import { getGradeScale } from "@/modules/academics/grade-scale";
import { myReport, type ReportClass } from "@/modules/academics/grades";
import type { GradeBand } from "@/modules/academics/grade-calc";

export interface ReportCardData {
  institutionName: string;
  student: { name: string; memberNumber: string };
  scale: GradeBand[];
  classes: (ReportClass & { attendance: Tally | null })[];
}

/**
 * A person's report card: PUBLISHED results only, with attendance. The caller
 * decides whose card it is (their own, or any member for an administrator); this
 * function only looks within the given institution.
 */
export async function studentReportCard(tx: Tx, institutionId: string, membershipId: string): Promise<ReportCardData> {
  const [row] = await tx
    .select({ name: users.fullName, memberNumber: memberships.memberNumber, institutionName: institutions.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(institutions, eq(institutions.id, memberships.institutionId))
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Student not found.");

  const { scale } = await getGradeScale(tx, institutionId);
  const [report, attendance] = await Promise.all([myReport(tx, membershipId, scale), myAttendance(tx, membershipId)]);
  return {
    institutionName: row.institutionName,
    student: { name: row.name, memberNumber: row.memberNumber },
    scale,
    classes: report.map((c) => ({ ...c, attendance: attendance.get(c.classId) ?? null })),
  };
}
