"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { announcementSchema, idSchema } from "@/lib/validations";
import { archiveAnnouncement, markAllRead, postAnnouncement } from "@/modules/announcements/service";

const markerOf = (ctx: AuthContext) => ({ institutionId: ctx.institutionId, userId: ctx.userId, membershipId: ctx.membershipId, role: ctx.role });
const scoped = <T>(ctx: AuthContext, fn: (tx: Tx) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, fn);

export async function postAnnouncementAction(values: unknown) {
  return runAction("announcements:post", async (ctx) => {
    const input = announcementSchema.parse(values);
    const row = await scoped(ctx, (tx) => postAnnouncement(tx, markerOf(ctx), input));
    revalidatePath("/announcements");
    revalidatePath("/", "layout");
    return { id: row.id };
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
