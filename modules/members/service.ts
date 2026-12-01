import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { institutions, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import type { MembershipStatus, Role } from "@/platform/auth/permissions";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface MemberRow {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  memberNumber: string;
  role: Role;
  status: MembershipStatus;
  idDocumentPath: string | null;
  createdAt: Date;
}

export async function listMembers(
  tx: Tx,
  opts: { status?: MembershipStatus; q?: string; page?: number; pageSize?: number },
) {
  const pageSize = opts.pageSize ?? 20;
  const page = Math.max(opts.page ?? 1, 1);

  const conditions: SQL[] = [];
  if (opts.status) conditions.push(eq(memberships.status, opts.status));
  const q = opts.q?.trim();
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(
      or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(memberships.memberNumber, pattern),
      )!,
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [items, [{ total }]] = await Promise.all([
    tx
      .select({
        membershipId: memberships.id,
        userId: users.id,
        fullName: users.fullName,
        email: users.email,
        memberNumber: memberships.memberNumber,
        role: memberships.role,
        status: memberships.status,
        idDocumentPath: memberships.idDocumentPath,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(where)
      .orderBy(desc(memberships.createdAt), asc(memberships.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    tx
      .select({ total: count() })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(where),
  ]);

  return {
    items: items as MemberRow[],
    total,
    page,
    pageSize,
    pageCount: Math.max(Math.ceil(total / pageSize), 1),
  };
}

export async function reviewMembership(
  tx: Tx,
  p: {
    institutionId: string;
    actorUserId: string;
    membershipId: string;
    decision: "APPROVED" | "REJECTED";
  },
) {
  const [row] = await tx
    .update(memberships)
    .set({
      status: p.decision,
      reviewedBy: p.actorUserId,
      reviewedAt: sql`now()`,
    })
    .where(
      and(eq(memberships.id, p.membershipId), eq(memberships.status, "PENDING")),
    )
    .returning({ userId: memberships.userId });

  if (!row) {
    throw new DomainError(
      "NOT_PENDING",
      "That request has already been reviewed or does not exist.",
    );
  }

  await recordAudit(tx, {
    institutionId: p.institutionId,
    actorUserId: p.actorUserId,
    action: p.decision === "APPROVED" ? "member.approved" : "member.rejected",
    entityType: "membership",
    entityId: p.membershipId,
    metadata: { memberId: row.userId },
  });

  const [person] = await tx
    .select({ fullName: users.fullName, email: users.email })
    .from(users)
    .where(eq(users.id, row.userId))
    .limit(1);

  return { userId: row.userId, ...person };
}

export async function changeRole(
  tx: Tx,
  p: {
    institutionId: string;
    actorUserId: string;
    membershipId: string;
    role: Role;
  },
) {
  const [target] = await tx
    .select({ role: memberships.role, userId: memberships.userId })
    .from(memberships)
    .where(eq(memberships.id, p.membershipId))
    .for("update")
    .limit(1);
  if (!target) throw new DomainError("NOT_FOUND", "Member not found.");
  if (target.role === p.role) return;

  if (target.role === "ADMIN" && p.role !== "ADMIN") {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(memberships)
      .where(and(eq(memberships.role, "ADMIN"), eq(memberships.status, "APPROVED")));
    if (n <= 1) {
      throw new DomainError(
        "LAST_ADMIN",
        "An institution must keep at least one administrator.",
      );
    }
  }

  await tx
    .update(memberships)
    .set({ role: p.role })
    .where(eq(memberships.id, p.membershipId));

  await recordAudit(tx, {
    institutionId: p.institutionId,
    actorUserId: p.actorUserId,
    action: "member.role_changed",
    entityType: "membership",
    entityId: p.membershipId,
    metadata: { from: target.role, to: p.role, memberId: target.userId },
  });
}

export interface RegisterParams {
  institutionId: string;
  userId: string;
  fullName: string;
  email: string;
  passwordHash: string;
  memberNumber: string;
  idDocumentPath: string;
}

/** Creates the person and their pending membership atomically. */
export async function registerMember(tx: Tx, p: RegisterParams) {
  try {
    await tx.insert(users).values({
      id: p.userId,
      fullName: p.fullName,
      email: p.email,
      password: p.passwordHash,
    });
    await tx.insert(memberships).values({
      userId: p.userId,
      institutionId: p.institutionId,
      memberNumber: p.memberNumber,
      idDocumentPath: p.idDocumentPath,
    });
  } catch (error) {
    if (isUniqueViolation(error, "users_email_unique")) {
      throw new DomainError(
        "EMAIL_TAKEN",
        "An account with this email already exists. Sign in, then open your institution's registration link again to join it.",
      );
    }
    if (isUniqueViolation(error, "memberships_institution_number_key")) {
      throw new DomainError(
        "NUMBER_TAKEN",
        "That ID number is already registered at this institution.",
      );
    }
    throw error;
  }
}

export interface MyInstitution {
  institutionId: string;
  slug: string;
  name: string;
  role: Role;
  status: MembershipStatus;
}

/**
 * Every active institution the person belongs to (and has not been rejected
 * from). Readable from any tenant context through the `self_read` policy, so one
 * query serves the switcher no matter which institution the request is in.
 */
export async function listMyInstitutions(tx: Tx, userId: string): Promise<MyInstitution[]> {
  return tx
    .select({
      institutionId: institutions.id,
      slug: institutions.slug,
      name: institutions.name,
      role: memberships.role,
      status: memberships.status,
    })
    .from(memberships)
    .innerJoin(institutions, eq(institutions.id, memberships.institutionId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(institutions.isActive, true),
        sql`${memberships.status} <> 'REJECTED'`,
      ),
    )
    .orderBy(asc(institutions.name));
}

/** The membership a person may switch into, or NOT_MEMBER. The database decides, never the client. */
export async function findSwitchTarget(tx: Tx, userId: string, institutionId: string) {
  const [row] = await tx
    .select({ institutionId: memberships.institutionId, status: memberships.status, name: institutions.name })
    .from(memberships)
    .innerJoin(institutions, eq(institutions.id, memberships.institutionId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.institutionId, institutionId),
        eq(institutions.isActive, true),
        sql`${memberships.status} <> 'REJECTED'`,
      ),
    )
    .limit(1);
  if (!row) throw new DomainError("NOT_MEMBER", "You are not a member of that institution.");
  return row;
}

export const MAX_MEMBERSHIPS_PER_PERSON = 10;

/**
 * An existing person asks to join an institution. Same rule as registration:
 * the request is PENDING until staff there verify the ID document.
 */
export async function requestMembership(
  tx: Tx,
  p: { institutionId: string; userId: string; memberNumber: string; idDocumentPath: string },
) {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(memberships)
    .where(eq(memberships.userId, p.userId));
  if (n >= MAX_MEMBERSHIPS_PER_PERSON) {
    throw new DomainError("TOO_MANY", "You already belong to the maximum number of institutions.");
  }

  try {
    const [row] = await tx
      .insert(memberships)
      .values({
        userId: p.userId,
        institutionId: p.institutionId,
        memberNumber: p.memberNumber,
        idDocumentPath: p.idDocumentPath,
      })
      .returning({ id: memberships.id });

    await recordAudit(tx, {
      institutionId: p.institutionId,
      actorUserId: p.userId,
      action: "member.requested",
      entityType: "membership",
      entityId: row!.id,
    });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "memberships_user_institution_key")) {
      throw new DomainError("ALREADY_MEMBER", "You already belong to this institution.");
    }
    if (isUniqueViolation(error, "memberships_institution_number_key")) {
      throw new DomainError("NUMBER_TAKEN", "That ID number is already registered at this institution.");
    }
    throw error;
  }
}
