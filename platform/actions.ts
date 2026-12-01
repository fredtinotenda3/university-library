import "server-only";
import { ZodError } from "zod";
import { auth } from "@/auth";
import {
  AuthorizationError,
  assertPermission,
  type AuthContext,
} from "@/platform/auth/context";
import type { Permission } from "@/platform/auth/permissions";
import { DomainError, fail, ok, type ActionResult } from "@/platform/errors";
import { allow } from "@/platform/security/rate-limit";

/**
 * Wraps every mutating server action. Server actions are public POST endpoints,
 * so each one must authenticate, authorise against the database, rate-limit and
 * translate failures into a safe message. Doing it in one place means an action
 * cannot forget a step.
 */
export async function runAction<T>(
  permission: Permission,
  fn: (ctx: AuthContext) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const ctx = await assertPermission(permission);
    if (!(await allow("mutation", ctx.userId))) {
      return fail("You are doing that too quickly. Please wait a moment.", "RATE_LIMITED");
    }
    return ok(await fn(ctx));
  } catch (error) {
    if (error instanceof AuthorizationError) return fail(error.message, error.code);
    if (error instanceof DomainError) return fail(error.message, error.code);
    if (error instanceof ZodError) {
      return fail(error.issues[0]?.message ?? "Invalid input.", "INVALID_INPUT");
    }
    console.error(`[action:${permission}]`, error);
    return fail("Something went wrong. Please try again.", "INTERNAL");
  }
}

/**
 * For actions that are about the PERSON rather than one institution: switching
 * institution, asking to join another. The caller needs a valid sign-in but no
 * permission in any particular institution (they may not belong to the target yet).
 */
export async function runUserAction<T>(
  name: string,
  fn: (user: { userId: string }) => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    const userId = (await auth())?.user?.id;
    if (!userId) return fail("Please sign in.", "UNAUTHENTICATED");
    if (!(await allow("mutation", userId))) {
      return fail("You are doing that too quickly. Please wait a moment.", "RATE_LIMITED");
    }
    return ok(await fn({ userId }));
  } catch (error) {
    if (error instanceof AuthorizationError) return fail(error.message, error.code);
    if (error instanceof DomainError) return fail(error.message, error.code);
    if (error instanceof ZodError) {
      return fail(error.issues[0]?.message ?? "Invalid input.", "INVALID_INPUT");
    }
    console.error(`[action:${name}]`, error);
    return fail("Something went wrong. Please try again.", "INTERNAL");
  }
}
