"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { institutionSettingsSchema } from "@/lib/validations";
import { updateInstitutionSettings } from "@/modules/institutions/service";

export async function updateInstitutionAction(values: unknown) {
  return runAction("institution:manage", async (ctx) => {
    const input = institutionSettingsSchema.parse(values);
    const result = await withTenant(
      getDb(),
      { institutionId: ctx.institutionId, userId: ctx.userId },
      (tx) =>
        updateInstitutionSettings(tx, {
          institutionId: ctx.institutionId,
          actorUserId: ctx.userId,
          values: input,
        }),
    );
    // Name, timezone and loan rules appear in the header, loans and borrow checks.
    revalidatePath("/", "layout");
    return { changed: result.changed };
  });
}
