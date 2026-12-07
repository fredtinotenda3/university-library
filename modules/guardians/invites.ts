import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { guardianInvites, guardianLinks, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { issueToken } from "@/platform/auth/tokens";
import { approved, linkGuardian } from "./service";

export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const MAX_OPEN_INVITES_PER_STUDENT = 10;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const hashInvite = (token: string) => createHash("sha256").update(token).digest("hex");

interface Actor {
  institutionId: string;
  actorUserId: string;
}

export interface IssuedInvite {
  /** The secret for the accept link. Exists only in the e-mail. */
  token: string;
  email: string;
  studentName: string;
  /** Set when a new account was created: the link to choose a password first. */
  passwordToken: string | null;
  recipientName: string | null;
}

/**
 * Invites a parent or guardian by e-mail. A person with no account gets one (unusable password, a normal password-setting link),
 * so the e-mail can only be used by whoever controls the address. Nothing is shared until the invited person accepts.
 */
export async function issueInvite(
  tx: Tx,
  a: Actor,
  v: { studentMembershipId: string; email: string; fullName?: string; relationship: string },
  now: Date = new Date(),
): Promise<IssuedInvite> {
  const student = await approved(tx, a.institutionId, v.studentMembershipId, "The student");
  const email = v.email.trim().toLowerCase();

  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"guardian-invite:" + a.institutionId + student.id}))`);

  const [existing] = await tx.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.email, email)).limit(1);
  let userId = existing?.id ?? null;
  let passwordToken: string | null = null;
  const recipientName = existing?.fullName ?? (v.fullName?.trim() || null);

  if (userId) {
    const [own] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.institutionId, a.institutionId), eq(memberships.userId, userId))).limit(1);
    if (own?.id === student.id) throw new DomainError("INVALID_LINK", "A person cannot be their own guardian.");
    if (own) {
      const [dup] = await tx
        .select({ id: guardianLinks.id })
        .from(guardianLinks)
        .where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.guardianMembershipId, own.id), eq(guardianLinks.studentMembershipId, student.id), isNull(guardianLinks.revokedAt)))
        .limit(1);
      if (dup) throw new DomainError("ALREADY_LINKED", "That person is already linked to this student.");
    }
  } else {
    if (!recipientName || recipientName.length < 3) throw new DomainError("NAME_REQUIRED", "Enter the parent's full name (at least 3 characters); they have no account yet.");
    const [u] = await tx
      .insert(users)
      // "!" is not a valid bcrypt hash: nobody can sign in until they choose a password from the e-mailed link.
      .values({ fullName: recipientName, email, password: `!unset-${randomBytes(24).toString("hex")}` })
      .returning({ id: users.id });
    userId = u!.id;
    await tx.insert(memberships).values({
      userId,
      institutionId: a.institutionId,
      role: "MEMBER",
      status: "APPROVED",
      memberNumber: `GRD-${randomBytes(5).toString("hex").toUpperCase()}`,
      reviewedBy: a.actorUserId,
      reviewedAt: now,
    });
    passwordToken = await issueToken(tx, userId, "INVITE", now);
  }

  // One live invitation per student and address: a new one replaces the old one.
  await tx
    .update(guardianInvites)
    .set({ revokedAt: now })
    .where(and(eq(guardianInvites.institutionId, a.institutionId), eq(guardianInvites.studentMembershipId, student.id), eq(guardianInvites.email, email), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt)));

  const [{ open }] = await tx
    .select({ open: sql<number>`count(*)::int` })
    .from(guardianInvites)
    .where(and(eq(guardianInvites.institutionId, a.institutionId), eq(guardianInvites.studentMembershipId, student.id), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt), gt(guardianInvites.expiresAt, now)));
  if (open >= MAX_OPEN_INVITES_PER_STUDENT) throw new DomainError("TOO_MANY", `This student already has ${MAX_OPEN_INVITES_PER_STUDENT} open invitations. Remove some first.`);

  const token = randomBytes(32).toString("base64url");
  await tx.insert(guardianInvites).values({
    institutionId: a.institutionId,
    studentMembershipId: student.id,
    email,
    relationship: v.relationship,
    tokenHash: hashInvite(token),
    expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
    createdBy: a.actorUserId,
    createdAt: now,
  });
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "guardian.invited",
    entityType: "membership",
    entityId: student.id,
    metadata: { student: student.name, relationship: v.relationship, newAccount: passwordToken !== null },
  });
  return { token, email, studentName: student.name, passwordToken, recipientName };
}

export async function revokeInvite(tx: Tx, a: Actor, id: string, now: Date = new Date()) {
  const [row] = await tx
    .update(guardianInvites)
    .set({ revokedAt: now })
    .where(and(eq(guardianInvites.institutionId, a.institutionId), eq(guardianInvites.id, id), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt)))
    .returning({ student: guardianInvites.studentMembershipId });
  if (!row) throw new DomainError("NOT_FOUND", "That invitation does not exist or was already used or removed.");
  await recordAudit(tx, { institutionId: a.institutionId, actorUserId: a.actorUserId, action: "guardian.invite_revoked", entityType: "membership", entityId: row.student });
}

/** Invitations still waiting, for the administrator. The secret is never shown again. */
export async function listOpenInvites(tx: Tx, institutionId: string, now: Date = new Date()) {
  const rows = await tx
    .select({
      id: guardianInvites.id,
      email: guardianInvites.email,
      relationship: guardianInvites.relationship,
      expiresAt: guardianInvites.expiresAt,
      studentName: users.fullName,
      studentNumber: memberships.memberNumber,
    })
    .from(guardianInvites)
    .innerJoin(memberships, and(eq(memberships.institutionId, guardianInvites.institutionId), eq(memberships.id, guardianInvites.studentMembershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(guardianInvites.institutionId, institutionId), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt)))
    .orderBy(asc(guardianInvites.expiresAt))
    .limit(500);
  return rows.map((r) => ({ ...r, expired: r.expiresAt <= now }));
}

type InviteRow = { id: string; studentMembershipId: string; email: string; relationship: string; createdBy: string | null };

async function openInviteByToken(tx: Tx, token: string, now: Date): Promise<InviteRow | null> {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await tx
    .select({ id: guardianInvites.id, studentMembershipId: guardianInvites.studentMembershipId, email: guardianInvites.email, relationship: guardianInvites.relationship, createdBy: guardianInvites.createdBy })
    .from(guardianInvites)
    .where(and(eq(guardianInvites.tokenHash, hashInvite(token)), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt), gt(guardianInvites.expiresAt, now)))
    .limit(1);
  return row ?? null;
}

const userEmail = async (tx: Tx, userId: string) => (await tx.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1))[0]?.email.toLowerCase() ?? null;

export type InvitePreview =
  | { state: "ok"; studentName: string; relationship: string }
  | { state: "wrong_account" }
  | { state: "invalid" };

/** What the accept page may show. Nothing about the invitation is revealed to a different signed-in person. */
export async function previewInvite(tx: Tx, userId: string, token: string, now: Date = new Date()): Promise<InvitePreview> {
  const inv = await openInviteByToken(tx, token, now);
  if (!inv) return { state: "invalid" };
  if ((await userEmail(tx, userId)) !== inv.email) return { state: "wrong_account" };
  const [s] = await tx
    .select({ name: users.fullName })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.id, inv.studentMembershipId))
    .limit(1);
  return { state: "ok", studentName: s?.name ?? "the student", relationship: inv.relationship };
}

/**
 * Accepts an invitation as the signed-in person. The invite is claimed by one atomic UPDATE (two clicks cannot both win), the person
 * must be signed in as the invited address, and everything happens in one transaction: if linking fails the invitation stays open.
 */
export async function acceptInvite(tx: Tx, v: { institutionId: string; userId: string; token: string }, now: Date = new Date()) {
  const bad = () => new DomainError("INVITE_INVALID", "This invitation is invalid, has expired, or was already used.");
  if (!TOKEN_RE.test(v.token)) throw bad();

  const email = await userEmail(tx, v.userId);
  const [claimed] = await tx
    .update(guardianInvites)
    .set({ acceptedAt: now, acceptedBy: v.userId })
    .where(and(eq(guardianInvites.tokenHash, hashInvite(v.token)), isNull(guardianInvites.acceptedAt), isNull(guardianInvites.revokedAt), gt(guardianInvites.expiresAt, now), eq(guardianInvites.email, email ?? "")))
    .returning({ studentMembershipId: guardianInvites.studentMembershipId, relationship: guardianInvites.relationship, createdBy: guardianInvites.createdBy });
  if (!claimed) {
    const exists = await openInviteByToken(tx, v.token, now);
    if (exists) throw new DomainError("INVITE_WRONG_ACCOUNT", "This invitation was sent to a different e-mail address. Sign in with that account.");
    throw bad();
  }

  let [mine] = await tx.select({ id: memberships.id, status: memberships.status }).from(memberships).where(and(eq(memberships.institutionId, v.institutionId), eq(memberships.userId, v.userId))).limit(1);
  if (!mine) {
    [mine] = await tx
      .insert(memberships)
      .values({ userId: v.userId, institutionId: v.institutionId, role: "MEMBER", status: "APPROVED", memberNumber: `GRD-${randomBytes(5).toString("hex").toUpperCase()}`, reviewedBy: claimed.createdBy, reviewedAt: now })
      .returning({ id: memberships.id, status: memberships.status });
  }
  if (mine!.status !== "APPROVED") throw new DomainError("NOT_APPROVED", "Your account at this institution is not approved yet. Ask the school to approve it, then open the link again.");

  const link = await linkGuardian(tx, { institutionId: v.institutionId, actorUserId: claimed.createdBy ?? v.userId }, { guardianMembershipId: mine!.id, studentMembershipId: claimed.studentMembershipId, relationship: claimed.relationship });
  await recordAudit(tx, { institutionId: v.institutionId, actorUserId: v.userId, action: "guardian.invite_accepted", entityType: "membership", entityId: claimed.studentMembershipId });
  return { linkId: link.id };
}
