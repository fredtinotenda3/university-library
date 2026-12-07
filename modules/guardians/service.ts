import { and, asc, eq, isNull } from "drizzle-orm";
import { guardianLinks, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";

interface Actor {
  institutionId: string;
  actorUserId: string;
}

export const MAX_CHILDREN_PER_GUARDIAN = 20;

export async function approved(tx: Tx, institutionId: string, membershipId: string, what: string) {
  const [m] = await tx
    .select({ id: memberships.id, name: users.fullName, status: memberships.status })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.institutionId, institutionId), eq(memberships.id, membershipId)))
    .limit(1);
  if (!m) throw new DomainError("NOT_FOUND", `${what} not found.`);
  if (m.status !== "APPROVED") throw new DomainError("NOT_APPROVED", `${what} must be an approved member first.`);
  return m;
}

export async function linkGuardian(tx: Tx, a: Actor, v: { guardianMembershipId: string; studentMembershipId: string; relationship: string }) {
  if (v.guardianMembershipId === v.studentMembershipId) throw new DomainError("INVALID_LINK", "A person cannot be their own guardian.");
  const guardian = await approved(tx, a.institutionId, v.guardianMembershipId, "The parent or guardian");
  const student = await approved(tx, a.institutionId, v.studentMembershipId, "The student");

  const existing = await tx
    .select({ student: guardianLinks.studentMembershipId })
    .from(guardianLinks)
    .where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.guardianMembershipId, guardian.id), isNull(guardianLinks.revokedAt)));
  if (existing.some((e) => e.student === student.id)) throw new DomainError("ALREADY_LINKED", `${guardian.name} is already linked to ${student.name}.`);
  if (existing.length >= MAX_CHILDREN_PER_GUARDIAN) throw new DomainError("TOO_MANY", `A guardian can be linked to at most ${MAX_CHILDREN_PER_GUARDIAN} students.`);

  const [row] = await tx
    .insert(guardianLinks)
    .values({ institutionId: a.institutionId, guardianMembershipId: guardian.id, studentMembershipId: student.id, relationship: v.relationship, createdBy: a.actorUserId })
    .returning({ id: guardianLinks.id });
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "guardian.linked",
    entityType: "membership",
    entityId: student.id,
    metadata: { guardian: guardian.name, student: student.name, relationship: v.relationship },
  });
  return row!;
}

export async function revokeLink(tx: Tx, a: Actor, linkId: string) {
  const [row] = await tx
    .update(guardianLinks)
    .set({ revokedAt: new Date(), revokedBy: a.actorUserId })
    .where(and(eq(guardianLinks.institutionId, a.institutionId), eq(guardianLinks.id, linkId), isNull(guardianLinks.revokedAt)))
    .returning({ student: guardianLinks.studentMembershipId, guardian: guardianLinks.guardianMembershipId });
  if (!row) throw new DomainError("NOT_FOUND", "That link does not exist or was already removed.");
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "guardian.unlinked",
    entityType: "membership",
    entityId: row.student,
    metadata: { guardianMembershipId: row.guardian },
  });
}

/** All active links, for the administrator. */
export async function listLinks(tx: Tx, institutionId: string) {
  const g = memberships;
  const rows = await tx
    .select({
      id: guardianLinks.id,
      relationship: guardianLinks.relationship,
      guardianMembershipId: guardianLinks.guardianMembershipId,
      studentMembershipId: guardianLinks.studentMembershipId,
      createdAt: guardianLinks.createdAt,
    })
    .from(guardianLinks)
    .where(and(eq(guardianLinks.institutionId, institutionId), isNull(guardianLinks.revokedAt)))
    .orderBy(asc(guardianLinks.createdAt))
    .limit(1000);
  if (rows.length === 0) return [];
  const people = await tx
    .select({ id: g.id, name: users.fullName, number: g.memberNumber })
    .from(g)
    .innerJoin(users, eq(users.id, g.userId))
    .where(eq(g.institutionId, institutionId));
  const by = new Map(people.map((p) => [p.id, p]));
  return rows.map((r) => ({
    ...r,
    guardianName: by.get(r.guardianMembershipId)?.name ?? "Unknown",
    studentName: by.get(r.studentMembershipId)?.name ?? "Unknown",
    studentNumber: by.get(r.studentMembershipId)?.number ?? "",
  }));
}

/** The students this person is an active guardian of. Only these may be shown to them. */
export async function myChildren(tx: Tx, institutionId: string, guardianMembershipId: string) {
  return tx
    .select({
      linkId: guardianLinks.id,
      membershipId: memberships.id,
      name: users.fullName,
      memberNumber: memberships.memberNumber,
      relationship: guardianLinks.relationship,
    })
    .from(guardianLinks)
    .innerJoin(memberships, and(eq(memberships.institutionId, guardianLinks.institutionId), eq(memberships.id, guardianLinks.studentMembershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(guardianLinks.institutionId, institutionId),
        eq(guardianLinks.guardianMembershipId, guardianMembershipId),
        isNull(guardianLinks.revokedAt),
        eq(memberships.status, "APPROVED"),
      ),
    )
    .orderBy(asc(users.fullName));
}

/** Throws NOT_FOUND unless this person is currently an active guardian of that student (deliberately indistinguishable from "no such student"). */
export async function assertGuardianOf(tx: Tx, institutionId: string, guardianMembershipId: string, studentMembershipId: string) {
  const kids = await myChildren(tx, institutionId, guardianMembershipId);
  const kid = kids.find((k) => k.membershipId === studentMembershipId);
  if (!kid) throw new DomainError("NOT_FOUND", "Student not found.");
  return kid;
}
