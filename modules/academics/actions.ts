"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import {
  academicYearSchema,
  assessmentSchema,
  attendanceSchema,
  marksSchema,
  publishSchema,
  classSchema,
  classUpdateSchema,
  enrolSchema,
  gradeScaleSchema,
  idSchema,
  slotSchema,
  subjectSchema,
} from "@/lib/validations";
import { createAssessment, saveMarks, setPublished } from "@/modules/academics/grades";
import { setGradeScale } from "@/modules/academics/grade-scale";
import { parseScaleText } from "@/modules/academics/grade-calc";
import { DomainError } from "@/platform/errors";
import { addSlot, removeSlot } from "@/modules/academics/timetable";
import { saveAttendance } from "@/modules/academics/attendance";
import { todayIn } from "@/platform/time";
import {
  createAcademicYear,
  createClass,
  createSubject,
  enrol,
  setCurrentAcademicYear,
  updateClass,
  withdraw,
} from "@/modules/academics/service";

const scoped = <T>(ctx: AuthContext, fn: (tx: Tx, actor: { institutionId: string; actorUserId: string }) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
    fn(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }),
  );

export async function createAcademicYearAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = academicYearSchema.parse(values);
    const row = await scoped(ctx, (tx, a) => createAcademicYear(tx, a, input));
    revalidatePath("/admin/academics");
    return { id: row.id };
  });
}

export async function setCurrentAcademicYearAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    const r = await scoped(ctx, (tx, a) => setCurrentAcademicYear(tx, a, id));
    revalidatePath("/admin/academics");
    return r;
  });
}

export async function createSubjectAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = subjectSchema.parse(values);
    const row = await scoped(ctx, (tx, a) => createSubject(tx, a, input));
    revalidatePath("/admin/academics");
    return { id: row.id };
  });
}

export async function createClassAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = classSchema.parse(values);
    const row = await scoped(ctx, (tx, a) => createClass(tx, a, input));
    revalidatePath("/admin/classes");
    return { id: row.id };
  });
}

export async function updateClassAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = classUpdateSchema.parse(values);
    await scoped(ctx, (tx, a) => updateClass(tx, a, input));
    revalidatePath("/admin/classes", "layout");
  });
}

export async function enrolAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = enrolSchema.parse(values);
    await scoped(ctx, (tx, a) => enrol(tx, a, input));
    revalidatePath("/admin/classes", "layout");
  });
}

export async function withdrawAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => withdraw(tx, a, id));
    revalidatePath("/admin/classes", "layout");
  });
}

export async function saveAttendanceAction(values: unknown) {
  return runAction("attendance:record", async (ctx) => {
    const input = attendanceSchema.parse(values);
    const counts = await scoped(ctx, (tx) =>
      saveAttendance(
        tx,
        { institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role },
        { ...input, today: todayIn(ctx.timezone) },
      ),
    );
    revalidatePath("/teach", "layout");
    revalidatePath("/my-classes");
    return counts;
  });
}

const markerOf = (ctx: AuthContext) => ({
  institutionId: ctx.institutionId,
  userId: ctx.userId,
  membershipId: ctx.membershipId,
  role: ctx.role,
});

export async function createAssessmentAction(values: unknown) {
  return runAction("grades:record", async (ctx) => {
    const input = assessmentSchema.parse(values);
    const row = await scoped(ctx, (tx) => createAssessment(tx, markerOf(ctx), input));
    revalidatePath("/teach", "layout");
    return { id: row.id };
  });
}

export async function saveMarksAction(values: unknown) {
  return runAction("grades:record", async (ctx) => {
    const input = marksSchema.parse(values);
    const r = await scoped(ctx, (tx) => saveMarks(tx, markerOf(ctx), input));
    revalidatePath("/teach", "layout");
    revalidatePath("/my-grades");
    return r;
  });
}

export async function setPublishedAction(values: unknown) {
  return runAction("grades:record", async (ctx) => {
    const input = publishSchema.parse(values);
    const r = await scoped(ctx, (tx) => setPublished(tx, markerOf(ctx), input.assessmentId, input.published));
    revalidatePath("/teach", "layout");
    revalidatePath("/my-grades");
    return r;
  });
}

export async function setGradeScaleAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { scale } = gradeScaleSchema.parse(values);
    let bands;
    try {
      bands = parseScaleText(scale);
    } catch (e) {
      throw new DomainError("INVALID_SCALE", e instanceof Error ? e.message : "Invalid grade scale.");
    }
    await scoped(ctx, (tx, a) => setGradeScale(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId }, bands));
    revalidatePath("/admin/academics");
    revalidatePath("/my-grades");
  });
}

export async function resetGradeScaleAction() {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => setGradeScale(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId }, null));
    revalidatePath("/admin/academics");
    revalidatePath("/my-grades");
  });
}

export async function addSlotAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = slotSchema.parse(values);
    await scoped(ctx, (tx, a) => addSlot(tx, a, input));
    revalidatePath("/admin/classes", "layout");
    revalidatePath("/timetable");
  });
}

export async function removeSlotAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => removeSlot(tx, a, id));
    revalidatePath("/admin/classes", "layout");
    revalidatePath("/timetable");
  });
}
