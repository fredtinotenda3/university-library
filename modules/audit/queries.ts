import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { auditLogs, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  actorName: string | null;
}

/** Newest first. Tenant scoping comes from row level security, not from this query. */
export async function listAudit(
  tx: Tx,
  opts: { q?: string; page?: number; pageSize?: number },
) {
  const pageSize = opts.pageSize ?? 25;
  const page = Math.max(opts.page ?? 1, 1);

  const conditions: SQL[] = [];
  const q = opts.q?.trim();
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push(or(ilike(auditLogs.action, pattern), ilike(users.fullName, pattern), ilike(auditLogs.entityType, pattern))!);
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [items, [{ total }]] = await Promise.all([
    tx
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    tx
      .select({ total: count() })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(where),
  ]);

  return {
    items: items as AuditRow[],
    total,
    page,
    pageSize,
    pageCount: Math.max(Math.ceil(total / pageSize), 1),
  };
}

const LABELS: Record<string, string> = {
  "loan.created": "Borrowed a book",
  "loan.returned": "Returned a book",
  "book.created": "Added a book",
  "book.updated": "Edited a book",
  "member.approved": "Approved a registration",
  "member.rejected": "Rejected a registration",
  "member.role_changed": "Changed a member's role",
  "institution.updated": "Changed institution settings",
  "member.requested": "Asked to join the institution",
  "academic_year.created": "Added an academic year",
  "academic_year.current_set": "Changed the current academic year",
  "subject.created": "Added a subject",
  "class.created": "Created a class",
  "class.updated": "Updated a class",
  "enrolment.created": "Enrolled someone in a class",
  "enrolment.withdrawn": "Withdrew someone from a class",
  "attendance.recorded": "Recorded attendance",
  "assessment.created": "Created an assessment",
  "assessment.published": "Published results",
  "assessment.unpublished": "Hid results from students",
  "marks.recorded": "Recorded marks",
  "grade_scale.updated": "Changed the grade scale",
  "members.imported": "Imported members from a file",
  "guardian.linked": "Linked a parent or guardian to a student",
  "guardian.unlinked": "Removed a parent or guardian link",
  "guardian.invited": "Invited a parent or guardian",
  "guardian.invite_revoked": "Removed a parent invitation",
  "guardian.invite_accepted": "A parent accepted an invitation",
  "fees.exported": "Downloaded a fee report",
  "fees.reminders_sent": "Sent fee reminders",
  "privacy.exported": "Downloaded a person's data",
  "privacy.member_erased": "Erased a person's identifiers",
  "announcement.posted": "Posted a notice",
  "announcement.archived": "Archived a notice",
  "fees.class_billed": "Billed a class",
  "fees.charged": "Charged a fee",
  "fees.payment_recorded": "Recorded a payment",
  "fees.charge_voided": "Voided a fee charge",
  "fees.payment_voided": "Voided a payment",
  "timetable.slot_added": "Added a timetable session",
  "timetable.slot_removed": "Removed a timetable session",
};

export const auditLabel = (action: string) => LABELS[action] ?? action;

/** One short, safe line describing what changed. Never renders raw JSON blobs. */
export function auditSummary(action: string, metadata: Record<string, unknown> | null): string {
  if (!metadata) return "";
  if (action === "institution.updated" && metadata.changes && typeof metadata.changes === "object") {
    return Object.entries(metadata.changes as Record<string, { from: unknown; to: unknown }>)
      .map(([k, v]) => `${k}: ${String(v?.from)} → ${String(v?.to)}`)
      .join(", ")
      .slice(0, 300);
  }
  if (action === "member.role_changed") return `${String(metadata.from)} → ${String(metadata.to)}`;
  return Object.entries(metadata)
    .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(", ")
    .slice(0, 300);
}

