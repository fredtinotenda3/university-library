import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { institutions, memberships, users } from "@/database/schema";
import {
  can,
  type MembershipStatus,
  type Permission,
  type Role,
} from "./permissions";

export interface AuthContext {
  userId: string;
  fullName: string;
  email: string;
  institutionId: string;
  institutionName: string;
  timezone: string;
  loanDays: number;
  maxActiveLoans: number;
  membershipId: string;
  memberNumber: string;
  role: Role;
  status: MembershipStatus;
}

export class AuthorizationError extends Error {
  constructor(
    public readonly code: "UNAUTHENTICATED" | "FORBIDDEN",
    message: string,
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/**
 * Authoritative identity for the current request.
 *
 * The JWT only says WHO is signed in and which institution they chose. Role and
 * approval status are re-read from the database on every request (once per
 * request thanks to `cache`), so revoking or demoting someone takes effect
 * immediately instead of when their token expires.
 */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  const institutionId = session?.user?.institutionId;
  if (!userId || !institutionId) return null;

  const db = getDb();
  const row = await withTenant(db, { institutionId, userId }, async (tx) => {
    const [m] = await tx
      .select({
        membershipId: memberships.id,
        memberNumber: memberships.memberNumber,
        role: memberships.role,
        status: memberships.status,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.userId, userId),
          eq(memberships.institutionId, institutionId),
        ),
      )
      .limit(1);
    return m ?? null;
  });
  if (!row) return null;

  const [[user], [inst]] = await Promise.all([
    db
      .select({ fullName: users.fullName, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        name: institutions.name,
        timezone: institutions.timezone,
        loanDays: institutions.loanDays,
        maxActiveLoans: institutions.maxActiveLoans,
        isActive: institutions.isActive,
      })
      .from(institutions)
      .where(eq(institutions.id, institutionId))
      .limit(1),
  ]);
  if (!user || !inst || !inst.isActive) return null;

  return {
    userId,
    fullName: user.fullName,
    email: user.email,
    institutionId,
    institutionName: inst.name,
    timezone: inst.timezone,
    loanDays: inst.loanDays,
    maxActiveLoans: inst.maxActiveLoans,
    ...row,
  };
});

/** For pages and layouts: redirect when signed out. */
export async function requireContext(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/sign-in");
  return ctx;
}

/** For pages: redirect away when the permission is missing. */
export async function requirePagePermission(
  permission: Permission,
  fallback = "/",
): Promise<AuthContext> {
  const ctx = await requireContext();
  if (!can(ctx.role, ctx.status, permission)) redirect(fallback);
  return ctx;
}

/** For server actions and route handlers: throws instead of redirecting. */
export async function assertPermission(
  permission: Permission,
): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new AuthorizationError("UNAUTHENTICATED", "Please sign in.");
  if (!can(ctx.role, ctx.status, permission)) {
    throw new AuthorizationError(
      "FORBIDDEN",
      "You do not have permission to do that.",
    );
  }
  return ctx;
}
