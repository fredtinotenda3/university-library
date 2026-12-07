"use server";

import { revalidatePath } from "next/cache";
import { unstable_update } from "@/auth";
import { runAction, runUserAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { acceptInviteSchema, guardianInviteSchema, guardianLinkSchema, idSchema } from "@/lib/validations";
import { linkGuardian, revokeLink } from "@/modules/guardians/service";
import { acceptInvite, issueInvite, revokeInvite } from "@/modules/guardians/invites";
import { deliver, siteUrl } from "@/platform/notifications/links";
import { guardianInviteEmail } from "@/platform/notifications/templates";

const scoped = <T>(ctx: AuthContext, fn: (tx: Tx, actor: { institutionId: string; actorUserId: string }) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
    fn(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }),
  );

export async function linkGuardianAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = guardianLinkSchema.parse(values);
    await scoped(ctx, (tx, a) => linkGuardian(tx, a, input));
    revalidatePath("/admin/guardians");
    revalidatePath("/", "layout");
  });
}

export async function revokeLinkAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => revokeLink(tx, a, id));
    revalidatePath("/admin/guardians");
    revalidatePath("/", "layout");
  });
}

export async function inviteGuardianAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const input = guardianInviteSchema.parse(values);
    const issued = await scoped(ctx, (tx, a) => issueInvite(tx, a, input));
    revalidatePath("/admin/guardians");

    // E-mail only after the invitation has committed. A mail failure never undoes it; the administrator is told.
    const base = siteUrl();
    if (!base) return { emailed: false, note: "Saved, but the site address is not configured so no e-mail was sent." };
    const accept = `/guardian-invite?i=${ctx.institutionId}&token=${issued.token}`;
    const link = issued.passwordToken ? `${base}/reset-password?token=${issued.passwordToken}&next=${encodeURIComponent(accept)}` : `${base}${accept}`;
    const sent = await deliver(issued.email, guardianInviteEmail(issued.recipientName, ctx.institutionName, issued.studentName, link, issued.passwordToken !== null), link);
    return { emailed: sent, note: sent ? undefined : "Saved, but the e-mail could not be queued. Remove the invitation and send it again." };
  });
}

export async function revokeInviteAction(values: unknown) {
  return runAction("academics:manage", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx, a) => revokeInvite(tx, a, id));
    revalidatePath("/admin/guardians");
  });
}

/** Any signed-in person may try an invitation; it only works for the address it was sent to. */
export async function acceptGuardianInviteAction(values: unknown) {
  return runUserAction("accept-guardian-invite", async ({ userId }) => {
    const { institutionId, token } = acceptInviteSchema.parse(values);
    await withTenant(getDb(), { institutionId, userId }, (tx) => acceptInvite(tx, { institutionId, userId, token }));
    await unstable_update({ user: { institutionId } });
    revalidatePath("/", "layout");
  });
}
