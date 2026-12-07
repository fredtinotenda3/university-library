"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { announcementSchema, idSchema } from "@/lib/validations";
import { deliverMany, mailReady, siteUrl } from "@/platform/notifications/links";
import { noticeEmail } from "@/platform/notifications/templates";
import { noticeRecipients } from "@/modules/announcements/recipients";
import { archiveAnnouncement, markAllRead, postAnnouncement } from "@/modules/announcements/service";

const markerOf = (ctx: AuthContext) => ({ institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role });
const scoped = <T>(ctx: AuthContext, fn: (tx: Tx) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, fn);

export async function postAnnouncementAction(values: unknown) {
  return runAction("announcements:post", async (ctx) => {
    const input = announcementSchema.parse(values);
    const { emailNotice, ...fields } = input;
    const row = await scoped(ctx, (tx) => postAnnouncement(tx, markerOf(ctx), fields));
    revalidatePath("/announcements");
    revalidatePath("/", "layout");
    if (!emailNotice) return { id: row.id };

    // E-mail only after the notice is saved. A mail problem never undoes the notice; the poster is told what happened.
    if (!mailReady()) return { id: row.id, message: "The notice is posted, but e-mail is not set up on this site, so nothing was e-mailed." };
    const { recipients, truncated } = await scoped(ctx, (tx) => noticeRecipients(tx, ctx.institutionId, input.classId ?? null, ctx.userId));
    const link = `${siteUrl()}/announcements`;
    const { sent, failed } = await deliverMany(recipients.map((r) => ({ to: r.email, mail: noticeEmail(ctx.institutionName, input.title, input.body, row.audience === "Everyone" ? `For everyone at ${ctx.institutionName}` : `For ${row.audience}`, link) })));
    const parts = [`${sent} e-mail${sent === 1 ? "" : "s"} queued`];
    if (failed) parts.push(`${failed} could not be queued`);
    if (truncated) parts.push("the list was cut at 1,000 people");
    return { id: row.id, message: parts.join("; ") + "." };
  });
}

export async function archiveAnnouncementAction(values: unknown) {
  return runAction("announcements:post", async (ctx) => {
    const { id } = idSchema.parse(values);
    await scoped(ctx, (tx) => archiveAnnouncement(tx, markerOf(ctx), id));
    revalidatePath("/announcements");
    revalidatePath("/", "layout");
  });
}

export async function markAllReadAction() {
  return runAction("academics:read", async (ctx) => {
    const n = await scoped(ctx, (tx) => markAllRead(tx, markerOf(ctx)));
    revalidatePath("/announcements");
    revalidatePath("/", "layout");
    return { marked: n };
  });
}
