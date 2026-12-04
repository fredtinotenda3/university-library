"use server";

import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { revalidatePath } from "next/cache";
import { importSchema } from "@/lib/validations";
import { planImport, runImport, type ImportPlan } from "@/modules/members/import";
import { deliver, siteUrl } from "@/platform/notifications/links";
import { addedEmail, inviteEmail } from "@/platform/notifications/templates";

export interface ImportOutcome {
  plan: ImportPlan;
  committed: boolean;
  created?: number;
  added?: number;
  skipped?: number;
  emailsQueued?: number;
  emailNote?: string;
}

/** Without `commit` this only checks the file. With it, everything is imported or nothing. */
export async function importMembersAction(values: unknown) {
  return runAction("members:manage", async (ctx): Promise<ImportOutcome> => {
    const { csv, commit } = importSchema.parse(values);
    const scope = { institutionId: ctx.institutionId, userId: ctx.userId };

    if (!commit) {
      const plan = await withTenant(getDb(), scope, (tx) => planImport(tx, ctx.institutionId, csv));
      return { plan, committed: false };
    }

    const result = await withTenant(getDb(), scope, (tx) => runImport(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, csv));
    revalidatePath("/admin/users");

    // E-mail only after the import has committed. Failures here never undo it.
    const base = siteUrl();
    let queued = 0;
    let emailNote: string | undefined;
    if (!base) {
      emailNote = "Invitations were not e-mailed because the site address is not configured. People can use “Forgot password” to set a password.";
    } else {
      const jobs = [
        ...result.created.map((c) => () => deliver(c.email, inviteEmail(c.fullName, ctx.institutionName, `${base}/reset-password?token=${c.token}`), `${base}/reset-password?token=${c.token}`)),
        ...result.added.map((c) => () => deliver(c.email, addedEmail(c.fullName, ctx.institutionName))),
      ];
      for (let i = 0; i < jobs.length; i += 10) {
        const results = await Promise.all(jobs.slice(i, i + 10).map((j) => j()));
        queued += results.filter(Boolean).length;
      }
      if (queued < jobs.length) emailNote = `${jobs.length - queued} e-mail(s) could not be queued. Those people can use “Forgot password”.`;
    }

    const plan = { rows: [], counts: { CREATE: result.created.length, ADD_EXISTING: result.added.length, SKIP_EXISTING: result.skipped, ERROR: 0 } };
    return { plan, committed: true, created: result.created.length, added: result.added.length, skipped: result.skipped, emailsQueued: queued, emailNote };
  });
}
