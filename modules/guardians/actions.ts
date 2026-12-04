"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { guardianLinkSchema, idSchema } from "@/lib/validations";
import { linkGuardian, revokeLink } from "@/modules/guardians/service";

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
