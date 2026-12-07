"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { billClassSchema, chargeSchema, feeReminderSchema, paymentSchema, voidSchema } from "@/lib/validations";
import { DomainError } from "@/platform/errors";
import { formatMoney } from "@/lib/money";
import { deliverMany, mailReady, siteUrl } from "@/platform/notifications/links";
import { feeReminderEmail } from "@/platform/notifications/templates";
import { claimReminders, REMINDER_COOLDOWN_DAYS } from "@/modules/fees/reminders";
import { billClass, chargeMember, recordPayment, voidCharge, voidPayment } from "@/modules/fees/service";
import { todayIn } from "@/platform/time";

const scoped = <T>(ctx: AuthContext, fn: (tx: Tx, actor: { institutionId: string; actorUserId: string }) => Promise<T>) =>
  withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
    fn(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }),
  );

const refresh = () => {
  revalidatePath("/admin/fees", "layout");
  revalidatePath("/my-fees");
};

export async function billClassAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { amount, ...rest } = billClassSchema.parse(values);
    const result = await scoped(ctx, (tx, a) => billClass(tx, a, { ...rest, amountCents: amount }));
    refresh();
    return result;
  });
}

export async function chargeAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { amount, ...rest } = chargeSchema.parse(values);
    await scoped(ctx, (tx, a) => chargeMember(tx, a, { ...rest, amountCents: amount }));
    refresh();
  });
}

export async function recordPaymentAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { amount, ...rest } = paymentSchema.parse(values);
    const row = await scoped(ctx, (tx, a) => recordPayment(tx, a, { ...rest, amountCents: amount, today: todayIn(ctx.timezone) }));
    refresh();
    return { id: row.id, receiptNumber: row.receiptNumber };
  });
}

export async function voidChargeAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { id, reason } = voidSchema.parse(values);
    await scoped(ctx, (tx, a) => voidCharge(tx, a, id, reason));
    refresh();
  });
}

export async function voidPaymentAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { id, reason } = voidSchema.parse(values);
    await scoped(ctx, (tx, a) => voidPayment(tx, a, id, reason));
    refresh();
  });
}

export async function sendFeeRemindersAction(values: unknown) {
  return runAction("fees:manage", async (ctx) => {
    const { overdueOnly } = feeReminderSchema.parse(values);
    // Checked BEFORE anything is recorded: a reminder that cannot be sent must not start the one-week cool-down.
    if (!mailReady()) throw new DomainError("EMAIL_NOT_CONFIGURED", "E-mail is not set up on this site (site address, QSTASH_TOKEN and RESEND_TOKEN), so reminders cannot be sent.");
    const today = todayIn(ctx.timezone);
    const plan = await withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
      claimReminders(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, today, new Date(), { overdueOnly }),
    );
    revalidatePath("/admin/fees");
    if (plan.people.length === 0) return { reminded: 0, message: "Nobody needed a reminder right now." };

    const base = siteUrl();
    const mails = plan.people.flatMap((p) =>
      p.recipients.map((r) => ({
        to: r.email,
        mail: feeReminderEmail(
          ctx.institutionName,
          p.name,
          p.lines.map((l) => ({ currency: l.currency, amount: formatMoney(l.balance, l.currency), overdue: l.overdue > 0 ? formatMoney(l.overdue, l.currency) : null })),
          `${base}${r.isParent ? "/family" : "/my-fees"}`,
          r.isParent,
        ),
      })),
    );
    const { sent, failed } = await deliverMany(mails);
    const parts = [`${plan.people.length} ${plan.people.length === 1 ? "person" : "people"} reminded (${sent} e-mails queued)`];
    if (failed) parts.push(`${failed} could not be queued; those people will not be reminded again for ${REMINDER_COOLDOWN_DAYS} days`);
    if (plan.recentlyReminded) parts.push(`${plan.recentlyReminded} skipped (reminded in the last ${REMINDER_COOLDOWN_DAYS} days)`);
    if (plan.unreachable) parts.push(`${plan.unreachable} have no e-mail address to use`);
    if (plan.truncated) parts.push("only the first 500 were included; send again later for the rest");
    return { reminded: plan.people.length, message: parts.join("; ") + "." };
  });
}
