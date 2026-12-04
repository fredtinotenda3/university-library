import { randomBytes } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { memberships, users } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import { parseCsv } from "@/lib/csv";
import { issueToken } from "@/platform/auth/tokens";

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_CHARS = 200_000;
/** Only ordinary roles can be granted by import; administrators and librarians are promoted deliberately. */
export const IMPORT_ROLES = ["MEMBER", "TEACHER"] as const;

const HEADERS: Record<string, "fullName" | "email" | "memberNumber" | "role"> = {
  full_name: "fullName",
  name: "fullName",
  email: "email",
  member_number: "memberNumber",
  id_number: "memberNumber",
  id: "memberNumber",
  role: "role",
};

const rowSchema = z.object({
  fullName: z.string().trim().min(3, "Name must be at least 3 characters").max(120, "Name is too long"),
  email: z.string().trim().toLowerCase().email("Invalid email").max(254, "Email is too long"),
  memberNumber: z
    .string()
    .trim()
    .min(3, "ID number must be at least 3 characters")
    .max(32, "ID number is too long")
    .regex(/^[A-Za-z0-9][A-Za-z0-9\-\/ ]*$/, "ID number may use letters, numbers, - or / only"),
  role: z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim().toUpperCase() : "MEMBER"), z.enum(IMPORT_ROLES, { message: "Role must be MEMBER or TEACHER" })),
});

export type ImportAction = "CREATE" | "ADD_EXISTING" | "SKIP_EXISTING" | "ERROR";

export interface ImportRow {
  line: number;
  fullName: string;
  email: string;
  memberNumber: string;
  role: string;
  action: ImportAction;
  problems: string[];
}

export interface ImportPlan {
  rows: ImportRow[];
  counts: Record<ImportAction, number>;
}

/** Parses and checks a CSV against the database. Writes nothing. */
export async function planImport(tx: Tx, institutionId: string, csv: string): Promise<ImportPlan> {
  if (csv.length > MAX_IMPORT_CHARS) throw new DomainError("IMPORT_TOO_LARGE", "The file is too large. Split it into smaller files.");
  let table: string[][];
  try {
    table = parseCsv(csv);
  } catch (e) {
    throw new DomainError("IMPORT_BAD_FILE", e instanceof Error ? e.message : "The file could not be read.");
  }
  if (table.length < 2) throw new DomainError("IMPORT_EMPTY", "The file needs a header row and at least one person.");
  if (table.length - 1 > MAX_IMPORT_ROWS) throw new DomainError("IMPORT_TOO_LARGE", `At most ${MAX_IMPORT_ROWS} people per file.`);

  const header = table[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const columns = header.map((h) => HEADERS[h]);
  const unknown = header.filter((_, i) => !columns[i]);
  if (unknown.length) throw new DomainError("IMPORT_BAD_HEADER", `Unknown column: ${unknown.join(", ")}. Use full_name, email, member_number and optionally role.`);
  for (const need of ["fullName", "email", "memberNumber"] as const) {
    if (!columns.includes(need)) throw new DomainError("IMPORT_BAD_HEADER", `The file has no ${need === "fullName" ? "full_name" : need === "memberNumber" ? "member_number" : "email"} column.`);
  }
  if (new Set(columns).size !== columns.length) throw new DomainError("IMPORT_BAD_HEADER", "A column appears twice.");

  const rows: ImportRow[] = table.slice(1).map((cells, i) => {
    const raw: Record<string, string> = {};
    columns.forEach((c, idx) => {
      raw[c!] = cells[idx] ?? "";
    });
    const parsed = rowSchema.safeParse(raw);
    const problems = parsed.success ? [] : parsed.error.issues.map((x) => x.message);
    if (cells.length > columns.length) problems.push("Too many columns on this line");
    const d = parsed.success ? parsed.data : null;
    return {
      line: i + 2,
      fullName: d?.fullName ?? (raw.fullName ?? "").trim(),
      email: d?.email ?? (raw.email ?? "").trim().toLowerCase(),
      memberNumber: d?.memberNumber ?? (raw.memberNumber ?? "").trim(),
      role: d?.role ?? "MEMBER",
      action: "CREATE" as ImportAction,
      problems,
    };
  });

  // Duplicates inside the file.
  const seenEmail = new Map<string, number>();
  const seenNumber = new Map<string, number>();
  for (const r of rows) {
    if (r.email) {
      const first = seenEmail.get(r.email);
      if (first) r.problems.push(`Same email as line ${first}`);
      else seenEmail.set(r.email, r.line);
    }
    if (r.memberNumber) {
      const key = r.memberNumber.toLowerCase();
      const first = seenNumber.get(key);
      if (first) r.problems.push(`Same ID number as line ${first}`);
      else seenNumber.set(key, r.line);
    }
  }

  // Against the database.
  const emails = [...seenEmail.keys()];
  const existingUsers = emails.length ? await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails)) : [];
  const userByEmail = new Map(existingUsers.map((u) => [u.email, u.id]));
  const members = await tx
    .select({ userId: memberships.userId, memberNumber: memberships.memberNumber })
    .from(memberships)
    .where(eq(memberships.institutionId, institutionId));
  const memberUserIds = new Set(members.map((m) => m.userId));
  const numberOwner = new Map(members.map((m) => [m.memberNumber.toLowerCase(), m.userId]));

  for (const r of rows) {
    if (r.problems.length) {
      r.action = "ERROR";
      continue;
    }
    const uid = userByEmail.get(r.email);
    if (uid && memberUserIds.has(uid)) {
      r.action = "SKIP_EXISTING";
      continue;
    }
    const owner = numberOwner.get(r.memberNumber.toLowerCase());
    if (owner) {
      r.action = "ERROR";
      r.problems.push("That ID number is already used by someone else here");
      continue;
    }
    r.action = uid ? "ADD_EXISTING" : "CREATE";
  }

  const counts: Record<ImportAction, number> = { CREATE: 0, ADD_EXISTING: 0, SKIP_EXISTING: 0, ERROR: 0 };
  for (const r of rows) counts[r.action]++;
  return { rows, counts };
}

export interface ImportResult {
  created: { userId: string; email: string; fullName: string; token: string }[];
  added: { userId: string; email: string; fullName: string }[];
  skipped: number;
}

/**
 * Applies a clean plan atomically (everything or nothing). New people get an unusable password and an
 * invitation token; existing accounts are simply added to this institution. Returns what to e-mail.
 */
export async function runImport(
  tx: Tx,
  a: { institutionId: string; actorUserId: string },
  csv: string,
  now: Date = new Date(),
): Promise<ImportResult> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"import:" + a.institutionId}))`);
  const plan = await planImport(tx, a.institutionId, csv);
  if (plan.counts.ERROR > 0) {
    throw new DomainError("IMPORT_HAS_ERRORS", `${plan.counts.ERROR} line(s) have problems. Fix them and check again; nothing was imported.`);
  }

  const result: ImportResult = { created: [], added: [], skipped: plan.counts.SKIP_EXISTING };
  try {
    for (const r of plan.rows) {
      if (r.action === "SKIP_EXISTING") continue;
      let userId: string;
      if (r.action === "CREATE") {
        const [u] = await tx
          .insert(users)
          // "!" is not a valid bcrypt hash, so nobody can sign in until they set a password from the invitation.
          .values({ fullName: r.fullName, email: r.email, password: `!unset-${randomBytes(24).toString("hex")}` })
          .returning({ id: users.id });
        userId = u!.id;
      } else {
        const [u] = await tx.select({ id: users.id }).from(users).where(eq(users.email, r.email)).limit(1);
        userId = u!.id;
      }
      await tx.insert(memberships).values({
        userId,
        institutionId: a.institutionId,
        role: r.role as (typeof IMPORT_ROLES)[number],
        status: "APPROVED",
        memberNumber: r.memberNumber,
        reviewedBy: a.actorUserId,
        reviewedAt: now,
      });
      if (r.action === "CREATE") {
        result.created.push({ userId, email: r.email, fullName: r.fullName, token: await issueToken(tx, userId, "INVITE", now) });
      } else {
        result.added.push({ userId, email: r.email, fullName: r.fullName });
      }
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new DomainError("IMPORT_CONFLICT", "Someone was registered while the import ran. Check the file again.");
    }
    throw error;
  }

  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "members.imported",
    entityType: "institution",
    entityId: a.institutionId,
    metadata: { created: result.created.length, added: result.added.length, skipped: result.skipped },
  });
  return result;
}
