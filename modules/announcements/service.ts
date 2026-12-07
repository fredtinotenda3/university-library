import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { announcementReads, announcements, classes, enrolments, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { loadClassFor, type Marker } from "@/modules/academics/attendance";

export const PAGE_SIZE = 30;

/** Who may see an announcement: administrators see all; others see institution-wide ones and those of classes they study in or teach. */
function visibleTo(who: Pick<Marker, "institutionId" | "membershipId" | "role">): SQL | undefined {
  if (who.role === "ADMIN") return undefined;
  return or(
    isNull(announcements.classId),
    inArray(
      announcements.classId,
      sql`(select ${enrolments.classId} from ${enrolments} where ${enrolments.institutionId} = ${who.institutionId} and ${enrolments.membershipId} = ${who.membershipId} and ${enrolments.status} = 'ACTIVE')`,
    ),
    inArray(
      announcements.classId,
      sql`(select ${classes.id} from ${classes} where ${classes.institutionId} = ${who.institutionId} and ${classes.teacherMembershipId} = ${who.membershipId})`,
    ),
  );
}

/** Posts a notice. Institution-wide notices are for administrators; a teacher may post to their own classes. */
export async function postAnnouncement(tx: Tx, who: Marker, v: { classId?: string; title: string; body: string }) {
  let className: string | null = null;
  if (v.classId) {
    className = (await loadClassFor(tx, who, v.classId)).name;
  } else if (who.role !== "ADMIN") {
    throw new DomainError("FORBIDDEN", "Only administrators can post to everyone. Choose one of your classes.");
  }
  const [row] = await tx
    .insert(announcements)
    .values({ institutionId: who.institutionId, classId: v.classId ?? null, title: v.title, body: v.body, authorMembershipId: who.membershipId })
    .returning({ id: announcements.id });
  await recordAudit(tx, {
    institutionId: who.institutionId,
    actorUserId: who.userId,
    action: "announcement.posted",
    entityType: "announcement",
    entityId: row!.id,
    metadata: { title: v.title, audience: className ?? "Everyone" },
  });
  return { id: row!.id, audience: className ?? "Everyone" };
}

/** Archives a notice: administrators any, authors their own. */
export async function archiveAnnouncement(tx: Tx, who: Marker, id: string) {
  const [a] = await tx
    .select({ id: announcements.id, author: announcements.authorMembershipId, title: announcements.title, archivedAt: announcements.archivedAt })
    .from(announcements)
    .where(and(eq(announcements.institutionId, who.institutionId), eq(announcements.id, id)))
    .limit(1);
  if (!a || a.archivedAt) throw new DomainError("NOT_FOUND", "That notice no longer exists.");
  if (who.role !== "ADMIN" && a.author !== who.membershipId) throw new DomainError("FORBIDDEN", "You can only archive your own notices.");
  await tx
    .update(announcements)
    .set({ archivedAt: new Date(), archivedBy: who.userId })
    .where(and(eq(announcements.institutionId, who.institutionId), eq(announcements.id, id), isNull(announcements.archivedAt)));
  await recordAudit(tx, {
    institutionId: who.institutionId,
    actorUserId: who.userId,
    action: "announcement.archived",
    entityType: "announcement",
    entityId: id,
    metadata: { title: a.title },
  });
}

export interface FeedItem {
  id: string;
  title: string;
  body: string;
  className: string | null;
  authorName: string;
  authorMembershipId: string;
  createdAt: Date;
  read: boolean;
}

export async function feed(tx: Tx, who: Marker, page = 1): Promise<{ items: FeedItem[]; hasMore: boolean }> {
  const rows = await tx
    .select({
      id: announcements.id,
      title: announcements.title,
      body: announcements.body,
      className: classes.name,
      authorName: users.fullName,
      authorMembershipId: announcements.authorMembershipId,
      createdAt: announcements.createdAt,
      readAt: announcementReads.readAt,
    })
    .from(announcements)
    .innerJoin(memberships, and(eq(memberships.institutionId, announcements.institutionId), eq(memberships.id, announcements.authorMembershipId)))
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(classes, and(eq(classes.institutionId, announcements.institutionId), eq(classes.id, announcements.classId)))
    .leftJoin(announcementReads, and(eq(announcementReads.announcementId, announcements.id), eq(announcementReads.membershipId, who.membershipId)))
    .where(and(eq(announcements.institutionId, who.institutionId), isNull(announcements.archivedAt), visibleTo(who)))
    .orderBy(desc(announcements.createdAt), desc(announcements.id))
    .limit(PAGE_SIZE + 1)
    .offset((Math.max(1, page) - 1) * PAGE_SIZE);
  return {
    items: rows.slice(0, PAGE_SIZE).map(({ readAt, ...r }) => ({ ...r, read: readAt !== null })),
    hasMore: rows.length > PAGE_SIZE,
  };
}

export async function unreadCount(tx: Tx, who: Marker): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)` })
    .from(announcements)
    .leftJoin(announcementReads, and(eq(announcementReads.announcementId, announcements.id), eq(announcementReads.membershipId, who.membershipId)))
    .where(and(eq(announcements.institutionId, who.institutionId), isNull(announcements.archivedAt), isNull(announcementReads.readAt), visibleTo(who)));
  return Number(r?.n ?? 0);
}

/** Marks every notice this person can see as read (idempotent). Returns how many were newly marked. */
export async function markAllRead(tx: Tx, who: Marker): Promise<number> {
  const unread = await tx
    .select({ id: announcements.id })
    .from(announcements)
    .leftJoin(announcementReads, and(eq(announcementReads.announcementId, announcements.id), eq(announcementReads.membershipId, who.membershipId)))
    .where(and(eq(announcements.institutionId, who.institutionId), isNull(announcements.archivedAt), isNull(announcementReads.readAt), visibleTo(who)))
    .limit(1000);
  if (unread.length === 0) return 0;
  await tx
    .insert(announcementReads)
    .values(unread.map((u) => ({ institutionId: who.institutionId, announcementId: u.id, membershipId: who.membershipId })))
    .onConflictDoNothing();
  return unread.length;
}

/** The classes this person may post to (administrators: all). */
export async function postableClasses(tx: Tx, who: Marker) {
  return tx
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(and(eq(classes.institutionId, who.institutionId), who.role === "ADMIN" ? undefined : eq(classes.teacherMembershipId, who.membershipId)))
    .orderBy(classes.name)
    .limit(500);
}
