"use server";

import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { institutions } from "@/database/schema";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { serverEnv } from "@/platform/config/server-env";
import { allow, clientIp } from "@/platform/security/rate-limit";
import { DomainError, fail, ok, type ActionResult } from "@/platform/errors";
import { registerMember } from "@/modules/members/service";
import { sendEmail } from "@/platform/notifications/email";
import { welcomeEmail } from "@/platform/notifications/templates";
import { getWorkflowClient } from "@/lib/workflow";
import { institutionSlugSchema, signInSchema, signUpSchema } from "@/lib/validations";

const TOO_FAST = "Too many attempts. Please wait a minute and try again.";

export async function signInWithCredentials(
  values: unknown,
): Promise<ActionResult> {
  const parsed = signInSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0].message, "INVALID_INPUT");

  if (!(await allow("auth", await clientIp()))) return fail(TOO_FAST, "RATE_LIMITED");

  try {
    await signIn("credentials", { ...parsed.data, redirect: false });
    return ok(undefined);
  } catch (error) {
    if (error instanceof AuthError) {
      const code = (error as AuthError & { code?: string }).code;
      if (code === "rate_limited") return fail(TOO_FAST, "RATE_LIMITED");
      // One message for "no such user" and "wrong password".
      return fail("Incorrect email or password.", "INVALID_CREDENTIALS");
    }
    console.error("[sign-in]", error);
    return fail("We could not sign you in. Please try again.", "INTERNAL");
  }
}

export async function signUp(values: unknown, institutionSlug?: string): Promise<ActionResult> {
  const parsed = signUpSchema.safeParse(values);
  if (!parsed.success) return fail(parsed.error.issues[0].message, "INVALID_INPUT");
  const input = parsed.data;

  // /join/<slug> registers into that institution; /sign-up uses the default one.
  let slug = serverEnv().DEFAULT_INSTITUTION_SLUG;
  if (institutionSlug !== undefined) {
    const s = institutionSlugSchema.safeParse(institutionSlug);
    if (!s.success) return fail("This registration link is not valid.", "NO_INSTITUTION");
    slug = s.data;
  }

  if (!(await allow("auth", await clientIp()))) return fail(TOO_FAST, "RATE_LIMITED");

  try {
    const db = getDb();
    const [institution] = await db
      .select({ id: institutions.id, name: institutions.name, isActive: institutions.isActive })
      .from(institutions)
      .where(eq(institutions.slug, slug))
      .limit(1);
    if (!institution?.isActive) {
      return fail("Registration is currently closed.", "NO_INSTITUTION");
    }

    const userId = randomUUID();
    const passwordHash = await hash(input.password, 12);

    await withTenant(db, { institutionId: institution.id, userId }, (tx) =>
      registerMember(tx, {
        institutionId: institution.id,
        userId,
        fullName: input.fullName,
        email: input.email,
        passwordHash,
        memberNumber: input.memberNumber,
        idDocumentPath: input.idDocumentPath,
      }),
    );

    // Best effort: neither may fail the registration that has already committed.
    const mail = welcomeEmail(input.fullName, institution.name);
    void sendEmail({ to: input.email, ...mail });
    void startOnboarding(input.email, input.fullName);

    return signInWithCredentials({ email: input.email, password: input.password });
  } catch (error) {
    if (error instanceof DomainError) return fail(error.message, error.code);
    console.error("[sign-up]", error);
    return fail("We could not create your account. Please try again.", "INTERNAL");
  }
}

async function startOnboarding(email: string, fullName: string) {
  try {
    const client = getWorkflowClient();
    const base = serverEnv().NEXT_PUBLIC_PROD_API_ENDPOINT;
    if (!client || !base) return;
    await client.trigger({
      url: `${base}/api/workflows/onboarding`,
      body: { email, fullName },
    });
  } catch (error) {
    console.error("[onboarding] failed to start workflow", error);
  }
}
