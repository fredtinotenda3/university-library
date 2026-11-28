import { eq } from "drizzle-orm";
import { institutions } from "@/database/schema";
import type { Database, Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { isUniqueViolation } from "@/platform/db/tenant";
import { recordAudit } from "@/platform/audit";
import type { InstitutionSettingsInput, NewInstitutionInput } from "@/lib/validations";

export interface InstitutionSettings {
  id: string;
  slug: string;
  name: string;
  type: "HIGH_SCHOOL" | "COLLEGE" | "UNIVERSITY";
  timezone: string;
  loanDays: number;
  maxActiveLoans: number;
}

const columns = {
  id: institutions.id,
  slug: institutions.slug,
  name: institutions.name,
  type: institutions.type,
  timezone: institutions.timezone,
  loanDays: institutions.loanDays,
  maxActiveLoans: institutions.maxActiveLoans,
};

export async function getInstitutionSettings(tx: Tx, institutionId: string): Promise<InstitutionSettings> {
  const [row] = await tx.select(columns).from(institutions).where(eq(institutions.id, institutionId)).limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Institution not found.");
  return row;
}

const FIELDS = ["name", "type", "timezone", "loanDays", "maxActiveLoans"] as const;

/**
 * Updates the caller's own institution. Row level security already confines the
 * UPDATE to that row and a column level grant keeps `slug` and `is_active` out of
 * reach; the explicit id filter is the application-level second line.
 * Records only the fields that actually changed.
 */
export async function updateInstitutionSettings(
  tx: Tx,
  p: { institutionId: string; actorUserId: string; values: InstitutionSettingsInput },
): Promise<{ changed: string[] }> {
  const [before] = await tx
    .select(columns)
    .from(institutions)
    .where(eq(institutions.id, p.institutionId))
    .for("update")
    .limit(1);
  if (!before) throw new DomainError("NOT_FOUND", "Institution not found.");

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of FIELDS) {
    if (before[f] !== p.values[f]) changes[f] = { from: before[f], to: p.values[f] };
  }
  const changed = Object.keys(changes);
  if (changed.length === 0) return { changed };

  const updated = await tx
    .update(institutions)
    .set({
      name: p.values.name,
      type: p.values.type,
      timezone: p.values.timezone,
      loanDays: p.values.loanDays,
      maxActiveLoans: p.values.maxActiveLoans,
    })
    .where(eq(institutions.id, p.institutionId))
    .returning({ id: institutions.id });
  if (updated.length !== 1) throw new DomainError("NOT_FOUND", "Institution not found.");

  await recordAudit(tx, {
    institutionId: p.institutionId,
    actorUserId: p.actorUserId,
    action: "institution.updated",
    entityType: "institution",
    entityId: p.institutionId,
    metadata: { changes },
  });
  return { changed };
}

/**
 * Operator-only (scripts/create-institution.ts, owner connection). Deliberately
 * not reachable from the web: the application role has no INSERT on institutions.
 */
export async function createInstitution(db: Database, input: NewInstitutionInput) {
  try {
    const [row] = await db
      .insert(institutions)
      .values({
        slug: input.slug,
        name: input.name,
        type: input.type,
        timezone: input.timezone,
        loanDays: input.loanDays,
        maxActiveLoans: input.maxActiveLoans,
      })
      .returning({ id: institutions.id, slug: institutions.slug, name: institutions.name });
    return row!;
  } catch (error) {
    if (isUniqueViolation(error, "institutions_slug_unique")) {
      throw new DomainError("SLUG_TAKEN", `The slug "${input.slug}" is already in use.`);
    }
    throw error;
  }
}
