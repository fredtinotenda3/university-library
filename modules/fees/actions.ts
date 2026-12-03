"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/platform/actions";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import type { AuthContext } from "@/platform/auth/context";
import type { Tx } from "@/platform/db/types";
import { billClassSchema, chargeSchema, paymentSchema, voidSchema } from "@/lib/validations";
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
