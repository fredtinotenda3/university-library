"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { unstable_update } from "@/auth";
import { institutions } from "@/database/schema";
import { runAction, runUserAction } from "@/platform/actions";
import { DomainError } from "@/platform/errors";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { requestMembershipSchema, reviewSchema, roleSchema, switchInstitutionSchema } from "@/lib/validations";
import { changeRole, findSwitchTarget, requestMembership, reviewMembership } from "@/modules/members/service";
import { sendEmail } from "@/platform/notifications/email";
import {
  approvalEmail,
  rejectionEmail,
} from "@/platform/notifications/templates";

export async function reviewMembershipAction(values: unknown) {
  return runAction("members:review", async (ctx) => {
    const input = reviewSchema.parse(values);
    const person = await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        reviewMembership(tx, {
          institutionId: ctx.institutionId,
          actorUserId: ctx.userId,
          membershipId: input.membershipId,
          decision: input.decision,
        }),
    );
    revalidatePath("/admin/account-requests");
    revalidatePath("/admin/users");
    revalidatePath("/admin");

    // After commit and best-effort: a mail outage must not undo the decision.
    const mail =
      input.decision === "APPROVED"
        ? approvalEmail(person.fullName, ctx.institutionName)
        : rejectionEmail(person.fullName, ctx.institutionName);
    void sendEmail({ to: person.email, ...mail });
  });
}

export async function changeRoleAction(values: unknown) {
  return runAction("members:manage", async (ctx) => {
    const input = roleSchema.parse(values);
    await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        changeRole(tx, {
          institutionId: ctx.institutionId,
          actorUserId: ctx.userId,
          membershipId: input.membershipId,
          role: input.role,
        }),
    );
    revalidatePath("/admin/users");
  });
}

/**
 * Moves the signed-in person to another institution they belong to. The
 * membership is checked in the database; the session only stores the choice.
 */
export async function switchInstitutionAction(values: unknown) {
  return runUserAction("switch-institution", async ({ userId }) => {
    const { institutionId } = switchInstitutionSchema.parse(values);
    await withTenant(getDb(), { institutionId, userId }, (tx) =>
      findSwitchTarget(tx, userId, institutionId),
    );
    await unstable_update({ user: { institutionId } });
    revalidatePath("/", "layout");
  });
}

/** An existing account asks to join another institution (PENDING until staff approve). */
export async function requestMembershipAction(values: unknown) {
  return runUserAction("request-membership", async ({ userId }) => {
    const input = requestMembershipSchema.parse(values);
    const db = getDb();
    const [inst] = await db
      .select({ id: institutions.id, name: institutions.name, isActive: institutions.isActive })
      .from(institutions)
      .where(eq(institutions.slug, input.institutionSlug))
      .limit(1);
    if (!inst?.isActive) throw new DomainError("NO_INSTITUTION", "This registration link is not valid.");

    await withTenant(db, { institutionId: inst.id, userId }, (tx) =>
      requestMembership(tx, {
        institutionId: inst.id,
        userId,
        memberNumber: input.memberNumber,
        idDocumentPath: input.idDocumentPath,
      }),
    );
    revalidatePath("/", "layout");
    return { institutionId: inst.id, institutionName: inst.name };
  });
}
