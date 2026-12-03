import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { academicYears, assessments, classes, enrolments, marks, memberships, subjects, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isCheckViolation, isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import { loadClassFor, type Marker } from "@/modules/academics/attendance";
import { DEFAULT_GRADE_SCALE, gradeFor, toScore, weightedPercent, type GradeBand } from "@/modules/academics/grade-calc";
import { getGradeScale } from "@/modules/academics/grade-scale";

export interface AssessmentSummary {
  id: string;
  title: string;
  kind: "TEST" | "EXAM" | "ASSIGNMENT";
  maxScore: number;
  weight: number;
  heldOn: string | null;
  isPublished: boolean;
  marked: number;
}

const markedCount = sql<number>`(
  SELECT count(*)::int FROM ${marks}
  WHERE ${marks.assessmentId} = ${assessments.id} AND ${marks.score} IS NOT NULL
)`;

/** The assessment, if this person may grade its class (administrators: any; teachers: their own). */
async function loadAssessmentFor(tx: Tx, who: Marker, assessmentId: string) {
  const [a] = await tx
    .select({
      id: assessments.id,
      classId: assessments.classId,
      title: assessments.title,
      maxScore: assessments.maxScore,
      isPublished: assessments.isPublished,
    })
    .from(assessments)
    .where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, assessmentId)))
    .limit(1);
  if (!a) throw new DomainError("NOT_FOUND", "Assessment not found.");
  await loadClassFor(tx, who, a.classId);
  return { ...a, maxScore: Number(a.maxScore) };
}

export async function createAssessment(
  tx: Tx,
  who: Marker,
  v: { classId: string; title: string; kind: "TEST" | "EXAM" | "ASSIGNMENT"; maxScore: number; weight: number; heldOn?: string },
) {
  await loadClassFor(tx, who, v.classId);
  try {
    const [row] = await tx
      .insert(assessments)
      .values({
        institutionId: who.institutionId,
        classId: v.classId,
        title: v.title,
        kind: v.kind,
        maxScore: v.maxScore.toFixed(2),
        weight: v.weight,
        heldOn: v.heldOn ?? null,
        createdBy: who.userId,
      })
      .returning({ id: assessments.id });
    await recordAudit(tx, {
      institutionId: who.institutionId,
      actorUserId: who.userId,
      action: "assessment.created",
      entityType: "assessment",
      entityId: row!.id,
      metadata: { title: v.title, kind: v.kind, max: v.maxScore, weight: v.weight },
    });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "assessments_class_title_key")) {
      throw new DomainError("TITLE_TAKEN", "This class already has an assessment with that title.");
    }
    throw error;
  }
}

export async function listAssessments(tx: Tx, who: Marker, classId: string): Promise<AssessmentSummary[]> {
  await loadClassFor(tx, who, classId);
  const rows = await tx
    .select({
      id: assessments.id,
      title: assessments.title,
      kind: assessments.kind,
      maxScore: assessments.maxScore,
      weight: assessments.weight,
      heldOn: assessments.heldOn,
      isPublished: assessments.isPublished,
      marked: markedCount,
    })
    .from(assessments)
    .where(eq(assessments.classId, classId))
    .orderBy(asc(assessments.heldOn), asc(assessments.createdAt));
  return rows.map((r) => ({ ...r, maxScore: Number(r.maxScore) }));
}

export async function getMarkSheet(tx: Tx, who: Marker, assessmentId: string) {
  const a = await loadAssessmentFor(tx, who, assessmentId);
  const [cls] = await tx.select({ name: classes.name }).from(classes).where(eq(classes.id, a.classId)).limit(1);
  const rows = await tx
    .select({
      membershipId: memberships.id,
      name: users.fullName,
      memberNumber: memberships.memberNumber,
      score: marks.score,
    })
    .from(enrolments)
    .innerJoin(memberships, and(eq(memberships.institutionId, enrolments.institutionId), eq(memberships.id, enrolments.membershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(marks, and(eq(marks.assessmentId, assessmentId), eq(marks.membershipId, enrolments.membershipId)))
    .where(and(eq(enrolments.classId, a.classId), eq(enrolments.status, "ACTIVE")))
    .orderBy(asc(users.fullName));
  return {
    assessment: a,
    className: cls?.name ?? "",
    rows: rows.map((r) => ({ ...r, score: toScore(r.score) })),
  };
}

export async function saveMarks(
  tx: Tx,
  who: Marker,
  v: { assessmentId: string; entries: { membershipId: string; score: number | null }[] },
) {
  const a = await loadAssessmentFor(tx, who, v.assessmentId);

  const ids = new Set(v.entries.map((e) => e.membershipId));
  if (ids.size !== v.entries.length) throw new DomainError("DUPLICATE", "A person appears twice in this sheet.");
  for (const e of v.entries) {
    if (e.score !== null && e.score > a.maxScore) {
      throw new DomainError("SCORE_TOO_HIGH", `A score cannot be above the maximum of ${a.maxScore}.`);
    }
  }

  const roster = await tx
    .select({ id: enrolments.membershipId })
    .from(enrolments)
    .where(and(eq(enrolments.classId, a.classId), eq(enrolments.status, "ACTIVE")));
  const active = new Set(roster.map((r) => r.id));
  if (v.entries.some((e) => !active.has(e.membershipId))) {
    throw new DomainError("INVALID_MEMBER", "Only people currently enrolled in this class can be marked.");
  }

  try {
    await tx
      .insert(marks)
      .values(
        v.entries.map((e) => ({
          institutionId: who.institutionId,
          assessmentId: v.assessmentId,
          membershipId: e.membershipId,
          score: e.score === null ? null : e.score.toFixed(2),
          recordedBy: who.userId,
        })),
      )
      .onConflictDoUpdate({
        target: [marks.assessmentId, marks.membershipId],
        set: { score: sql`excluded.score`, recordedBy: sql`excluded.recorded_by`, recordedAt: sql`now()` },
      });
  } catch (error) {
    if (isCheckViolation(error)) throw new DomainError("SCORE_TOO_HIGH", "A score is outside the allowed range.");
    throw error;
  }

  const graded = v.entries.filter((e) => e.score !== null).length;
  await recordAudit(tx, {
    institutionId: who.institutionId,
    actorUserId: who.userId,
    action: "marks.recorded",
    entityType: "assessment",
    entityId: v.assessmentId,
    metadata: { title: a.title, graded, cleared: v.entries.length - graded, published: a.isPublished },
  });
  return { graded };
}

export async function setPublished(tx: Tx, who: Marker, assessmentId: string, published: boolean) {
  const a = await loadAssessmentFor(tx, who, assessmentId);
  if (a.isPublished === published) return { changed: false };
  await tx
    .update(assessments)
    .set({ isPublished: published })
    .where(and(eq(assessments.institutionId, who.institutionId), eq(assessments.id, assessmentId)));
  await recordAudit(tx, {
    institutionId: who.institutionId,
    actorUserId: who.userId,
    action: published ? "assessment.published" : "assessment.unpublished",
    entityType: "assessment",
    entityId: assessmentId,
    metadata: { title: a.title },
  });
  return { changed: true };
}

export interface GradebookRow {
  membershipId: string;
  name: string;
  memberNumber: string;
  scores: Record<string, number | null>;
  percent: number | null;
  grade: string | null;
}

/** Teacher view: everyone's marks across all assessments, with the weighted result. */
export async function classGradebook(tx: Tx, who: Marker, classId: string) {
  const list = await listAssessments(tx, who, classId);
  const { scale } = await getGradeScale(tx, who.institutionId);
  const students = await tx
    .select({ membershipId: memberships.id, name: users.fullName, memberNumber: memberships.memberNumber })
    .from(enrolments)
    .innerJoin(memberships, and(eq(memberships.institutionId, enrolments.institutionId), eq(memberships.id, enrolments.membershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(enrolments.classId, classId), eq(enrolments.status, "ACTIVE")))
    .orderBy(asc(users.fullName));
  const all = await tx
    .select({ assessmentId: marks.assessmentId, membershipId: marks.membershipId, score: marks.score })
    .from(marks)
    .innerJoin(assessments, and(eq(assessments.institutionId, marks.institutionId), eq(assessments.id, marks.assessmentId)))
    .where(eq(assessments.classId, classId));

  const byKey = new Map(all.map((m) => [`${m.assessmentId}:${m.membershipId}`, toScore(m.score)]));
  const rows: GradebookRow[] = students.map((s) => {
    const scores: Record<string, number | null> = {};
    for (const a of list) scores[a.id] = byKey.get(`${a.id}:${s.membershipId}`) ?? null;
    const percent = weightedPercent(list.map((a) => ({ score: scores[a.id] ?? null, max: a.maxScore, weight: a.weight })));
    return { ...s, scores, percent, grade: gradeFor(percent, scale) };
  });
  return { assessments: list, rows };
}

export interface ReportClass {
  classId: string;
  className: string;
  yearName: string;
  subjectCode: string | null;
  subjectName: string | null;
  teacherName: string | null;
  items: { title: string; kind: string; heldOn: string | null; score: number | null; max: number; weight: number }[];
  percent: number | null;
  grade: string | null;
}

/**
 * A person's own results. ONLY published assessments are included, so unpublished
 * marks never leave the teacher's view.
 */
export async function myReport(
  tx: Tx,
  membershipId: string,
  scale: readonly GradeBand[] = DEFAULT_GRADE_SCALE,
): Promise<ReportClass[]> {
  const teacherMembership = alias(memberships, "teacher_membership");
  const teacherUser = alias(users, "teacher_user");
  const rows = await tx
    .select({
      classId: classes.id,
      className: classes.name,
      yearName: academicYears.name,
      subjectCode: subjects.code,
      subjectName: subjects.name,
      teacherName: teacherUser.fullName,
      title: assessments.title,
      kind: assessments.kind,
      heldOn: assessments.heldOn,
      max: assessments.maxScore,
      weight: assessments.weight,
      score: marks.score,
    })
    .from(enrolments)
    .innerJoin(classes, and(eq(classes.institutionId, enrolments.institutionId), eq(classes.id, enrolments.classId)))
    .innerJoin(academicYears, and(eq(academicYears.institutionId, classes.institutionId), eq(academicYears.id, classes.academicYearId)))
    .leftJoin(subjects, and(eq(subjects.institutionId, classes.institutionId), eq(subjects.id, classes.subjectId)))
    .leftJoin(teacherMembership, and(eq(teacherMembership.institutionId, classes.institutionId), eq(teacherMembership.id, classes.teacherMembershipId)))
    .leftJoin(teacherUser, eq(teacherUser.id, teacherMembership.userId))
    .innerJoin(assessments, and(eq(assessments.institutionId, classes.institutionId), eq(assessments.classId, classes.id), eq(assessments.isPublished, true)))
    .leftJoin(marks, and(eq(marks.assessmentId, assessments.id), eq(marks.membershipId, membershipId)))
    .where(and(eq(enrolments.membershipId, membershipId), eq(enrolments.status, "ACTIVE")))
    .orderBy(asc(classes.name), asc(assessments.heldOn), asc(assessments.createdAt));

  const out = new Map<string, ReportClass>();
  for (const r of rows) {
    const c = out.get(r.classId) ?? { classId: r.classId, className: r.className, yearName: r.yearName, subjectCode: r.subjectCode, subjectName: r.subjectName, teacherName: r.teacherName, items: [], percent: null, grade: null };
    c.items.push({ title: r.title, kind: r.kind, heldOn: r.heldOn, score: toScore(r.score), max: Number(r.max), weight: r.weight });
    out.set(r.classId, c);
  }
  return [...out.values()].map((c) => {
    const percent = weightedPercent(c.items);
    return { ...c, percent, grade: gradeFor(percent, scale) };
  });
}
