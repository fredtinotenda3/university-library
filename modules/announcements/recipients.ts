import { and, eq, isNull } from "drizzle-orm";
import { classes, enrolments, guardianLinks, memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { mailable } from "@/modules/fees/reminders";

export const MAX_NOTICE_RECIPIENTS = 1000;

export interface NoticeRecipient {
  email: string;
  fullName: string;
}

/**
 * Who a notice e-mail goes to: for the whole institution, every approved member; for a class, its enrolled students, their linked
 * parents and the class teacher. Never the author, never deleted accounts, each address once.
 */
export async function noticeRecipients(tx: Tx, institutionId: string, classId: string | null, authorUserId: string): Promise<{ recipients: NoticeRecipient[]; truncated: boolean }> {
  type Row = { userId: string; email: string; fullName: string };
  let rows: Row[];
  if (!classId) {
    rows = await tx
      .select({ userId: users.id, email: users.email, fullName: users.fullName })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.institutionId, institutionId), eq(memberships.status, "APPROVED")));
  } else {
    const students = await tx
      .select({ id: memberships.id, userId: users.id, email: users.email, fullName: users.fullName })
      .from(enrolments)
      .innerJoin(memberships, and(eq(memberships.institutionId, enrolments.institutionId), eq(memberships.id, enrolments.membershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(enrolments.institutionId, institutionId), eq(enrolments.classId, classId), eq(enrolments.status, "ACTIVE"), eq(memberships.status, "APPROVED")));
    const parents = await tx
      .select({ student: guardianLinks.studentMembershipId, userId: users.id, email: users.email, fullName: users.fullName })
      .from(guardianLinks)
      .innerJoin(memberships, and(eq(memberships.institutionId, guardianLinks.institutionId), eq(memberships.id, guardianLinks.guardianMembershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(guardianLinks.institutionId, institutionId), isNull(guardianLinks.revokedAt), eq(memberships.status, "APPROVED")));
    const ids = new Set(students.map((s) => s.id));
    const teacher = await tx
      .select({ userId: users.id, email: users.email, fullName: users.fullName })
      .from(classes)
      .innerJoin(memberships, and(eq(memberships.institutionId, classes.institutionId), eq(memberships.id, classes.teacherMembershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(classes.institutionId, institutionId), eq(classes.id, classId)));
    rows = [...students, ...parents.filter((p) => ids.has(p.student)), ...teacher];
  }
  const seen = new Set<string>();
  const recipients: NoticeRecipient[] = [];
  for (const r of rows) {
    const e = r.email.toLowerCase();
    if (r.userId === authorUserId || !mailable(e) || seen.has(e)) continue;
    seen.add(e);
    recipients.push({ email: e, fullName: r.fullName });
  }
  return { recipients: recipients.slice(0, MAX_NOTICE_RECIPIENTS), truncated: recipients.length > MAX_NOTICE_RECIPIENTS };
}
