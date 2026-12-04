"use server";

import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { users } from "@/database/schema";
import { getDb } from "@/platform/db/client";
import { allow, clientIp } from "@/platform/security/rate-limit";
import { fail, ok, type ActionResult } from "@/platform/errors";
import { consumeToken, issueToken } from "@/platform/auth/tokens";
import { deliver, siteUrl } from "@/platform/notifications/links";
import { resetEmail } from "@/platform/notifications/templates";
import { forgotPasswordSchema, resetPasswordSchema } from "@/lib/validations";

const TOO_FAST = "Too many attempts. Please wait a few minutes and try again.";

/**
 * Always answers the same way, whether or not the address has an account, so it cannot be used to
 * find out who is registered. Limited per network address and per e-mail address.
 */
export async function requestPasswordReset(values: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0]!.message, "INVALID_INPUT");
  const { email } = parsed.data;

  if (!(await allow("auth", await clientIp())) || !(await allow("credentials", `reset|${email}`))) return fail(TOO_FAST, "RATE_LIMITED");

  try {
    const db = getDb();
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    const base = siteUrl();
    if (user) {
      const token = await issueToken(db, user.id, "RESET");
      const link = `${base ?? "http://localhost:3000"}/reset-password?token=${token}`;
      if (base) await deliver(email, resetEmail(link), link);
      else if (process.env.NODE_ENV !== "production") console.info(`[email:dev] Reset password -> ${email}: ${link}`);
      else console.error("[password-reset] NEXT_PUBLIC_PROD_API_ENDPOINT is not set; cannot build a reset link");
    }
  } catch (error) {
    console.error("[password-reset]", error);
  }
  return ok(undefined);
}

export async function completePasswordReset(values: unknown): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0]!.message, "INVALID_INPUT");
  if (!(await allow("auth", await clientIp()))) return fail(TOO_FAST, "RATE_LIMITED");

  try {
    const passwordHash = await hash(parsed.data.password, 12);
    const done = await consumeToken(getDb(), parsed.data.token, passwordHash);
    if (!done) return fail("This link is invalid or has expired. Ask for a new one.", "INVALID_TOKEN");
    return ok(undefined);
  } catch (error) {
    console.error("[password-reset]", error);
    return fail("We could not change your password. Please try again.", "INTERNAL");
  }
}

