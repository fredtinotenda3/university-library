"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import {
  academicYearUpdateSchema,
  addMemberSchema,
  announcementUpdateSchema,
  assessmentUpdateSchema,
  classRenameSchema,
  guardianRelationshipSchema,
  idSchema,
  memberActiveSchema,
  memberUpdateSchema,
  slotUpdateSchema,
  subjectUpdateSchema,
} from "@/lib/validations";
import { toCsv } from "@/lib/csv";
import { runImport } from "@/modules/members/import";
import { deliver, siteUrl } from "@/platform/notifications/links";
import { addedEmail, inviteEmail } from "@/platform/notifications/templates";
import {
  deleteAcademicYear,
  deleteAssessment,
  deleteBook,
  deleteClass,
  deleteSubject,
  renameClass,
  setMemberActive,
  updateAcademicYear,
  updateAnnouncement,
  updateAssessment,
  updateGuardianRelationship,
  updateMember,
  updateSlot,
  updateSubject,
} from "@/modules/manage/service";

const scoped = <T>(ctx: AuthContext, fn: (tx: Tx, a: { institutionId: string; actorUserId: string }) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) => fn(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }));

const marker = (ctx: AuthContext) => ({ institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role });

/* -------------------------------- Academics -------------------------------- */

export async function updateAcademicYearAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => updateAcademicYear(tx, a, academicYearUpdateSchema.parse(values)));
    revalidatePath("/admin", "layout");
  });
}
export async function deleteAcademicYearAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => deleteAcademicYear(tx, a, id));
    revalidatePath("/admin", "layout");
  });
}
export async function updateSubjectAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => updateSubject(tx, a, subjectUpdateSchema.parse(values)));
    revalidatePath("/admin", "layout");
  });
}
export async function deleteSubjectAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => deleteSubject(tx, a, id));
    revalidatePath("/admin", "layout");
  });
}
export async function renameClassAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => renameClass(tx, a, classRenameSchema.parse(values)));
    revalidatePath("/admin", "layout");
  });
}
export async function deleteClassAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => deleteClass(tx, a, id));
    revalidatePath("/admin", "layout");
  });
}
export async function updateSlotAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => updateSlot(tx, a, slotUpdateSchema.parse(values)));
    revalidatePath("/admin", "layout");
    revalidatePath("/timetable");
  });
}
export async function updateGuardianRelationshipAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => updateGuardianRelationship(tx, a, guardianRelationshipSchema.parse(values)));
    revalidatePath("/admin/guardians");
  });
}

/* ------------------------------ Teaching and notices ----------------------- */

export async function updateAssessmentAction(values: unknown) {
  return runAction("grades:record", async (ctx) => {
    const input = assessmentUpdateSchema.parse(values);
    await scoped(ctx, (tx) => updateAssessment(tx, marker(ctx), input));
    revalidatePath("/teach", "layout");
    revalidatePath("/my-grades");
  });
}
export async function deleteAssessmentAction(values: unknown) {
  return runAction("grades:record", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx) => deleteAssessment(tx, marker(ctx), id));
    revalidatePath("/teach", "layout");
    revalidatePath("/my-grades");
  });
}
export async function updateAnnouncementAction(values: unknown) {
  return runAction("announcements:post", async (ctx) => {
    const input = announcementUpdateSchema.parse(values);
    await scoped(ctx, (tx) => updateAnnouncement(tx, marker(ctx), input));
    revalidatePath("/announcements");
  });
}

/* ----------------------------------- Library -------------------------------- */

export async function deleteBookAction(values: unknown) {
  return runAction("books:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => deleteBook(tx, a, id));
    revalidatePath("/admin/books");
    revalidatePath("/library");
    revalidatePath("/");
  });
}

/* ----------------------------------- Members -------------------------------- */

/** Adds one person (or adds an existing account to this institution) and e-mails an invitation. Same rules as the CSV import. */
export async function addMemberAction(values: unknown) {
  return runAction("members:manage", async (ctx) => {
    const v = addMemberSchema.parse(values);
    const csv = toCsv([["full_name", "email", "member_number", "role"], [v.fullName, v.email, v.memberNumber, v.role]]);
    const result = await scoped(ctx, (tx, a) => runImport(tx, a, csv));
    revalidatePath("/admin/users");

    if (result.skipped > 0) return { message: "That person is already a member here, so nothing was added." };
    const base = siteUrl();
    if (!base) return { message: "Added. The invitation was not e-mailed because the site address is not configured; they can use “Forgot password”." };
    const c = result.created[0];
    const sent = c
      ? await deliver(c.email, inviteEmail(c.fullName, ctx.institutionName, `${base}/reset-password?token=${c.token}`), `${base}/reset-password?token=${c.token}`)
      : await deliver(v.email, addedEmail(v.fullName, ctx.institutionName));
    return { message: sent ? "An invitation was e-mailed." : "Added, but the e-mail could not be queued. They can use “Forgot password”." };
  });
}

export async function updateMemberAction(values: unknown) {
  return runAction("members:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => updateMember(tx, a, memberUpdateSchema.parse(values)));
    revalidatePath("/admin", "layout");
  });
}

export async function setMemberActiveAction(values: unknown) {
  return runAction("members:manage", async (ctx) => {
    await scoped(ctx, (tx, a) => setMemberActive(tx, a, memberActiveSchema.parse(values)));
    revalidatePath("/admin", "layout");
  });
}
