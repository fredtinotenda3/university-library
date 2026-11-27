"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { reviewSchema, roleSchema } from "@/lib/validations";
import { changeRole, reviewMembership } from "@/modules/members/service";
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
