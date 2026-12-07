"use server";

import { revalidatePath } from "next/cache";
import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { signOut } from "@/auth";
import { users } from "@/database/schema";
import { runAction, runUserAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { DomainError } from "@/platform/errors";
import { allow } from "@/platform/security/rate-limit";
import { deletePrivateFile } from "@/platform/files/imagekit";
import { deleteAccountSchema, eraseMemberSchema } from "@/lib/validations";
import { deleteOwnAccount, eraseMember } from "@/modules/privacy/service";

export async function eraseMemberAction(values: unknown) {
  return runAction("privacy:manage", async (ctx) => {
    const { membershipId, reason } = eraseMemberSchema.parse(values);
    const result = await withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
      eraseMember(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, membershipId, reason),
    );
    revalidatePath("/admin/privacy");
    revalidatePath("/admin/users");
    // After the commit: the ID card image goes too. If that fails the record is still erased; the log line says which file to remove by hand.
    const fileRemoved = result.idDocumentPath ? await deletePrivateFile(result.idDocumentPath) : true;
    return { fileRemoved };
  });
}

/** The signed-in person deletes their own account everywhere. Needs the password again. */
export async function deleteAccountAction(values: unknown) {
  return runUserAction("delete-account", async ({ userId }) => {
    const { password } = deleteAccountSchema.parse(values);
    if (!(await allow("credentials", `delete|${userId}`))) throw new DomainError("RATE_LIMITED", "Too many attempts. Wait a few minutes.");
    const [u] = await getDb().select({ password: users.password }).from(users).where(eq(users.id, userId)).limit(1);
    if (!u || !u.password.startsWith("$2") || !(await compare(password, u.password))) throw new DomainError("WRONG_PASSWORD", "That password is not correct.");

    const { idDocumentPaths } = await deleteOwnAccount(getDb(), userId);
    for (const p of idDocumentPaths) await deletePrivateFile(p);
    return { deleted: true };
  });
}

/** Called by the browser right after the account is deleted: ends the session and leaves the site. */
export async function signOutAfterDeletionAction() {
  await signOut({ redirectTo: "/sign-in" });
}
