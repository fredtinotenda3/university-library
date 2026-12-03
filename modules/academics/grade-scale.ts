import { eq } from "drizzle-orm";
import { institutions } from "@/database/schema";
import type { Tx } from "@/platform/db/types";
import { DomainError } from "@/platform/errors";
import { recordAudit } from "@/platform/audit";
import { DEFAULT_GRADE_SCALE, formatScaleText, validateScale, type GradeBand } from "@/modules/academics/grade-calc";

export interface ScaleInfo {
  scale: GradeBand[];
  isCustom: boolean;
}

/** The institution's grade scale, or the built-in default. A malformed stored value falls back to the default. */
export async function getGradeScale(tx: Tx, institutionId: string): Promise<ScaleInfo> {
  const [row] = await tx
    .select({ gradeScale: institutions.gradeScale })
    .from(institutions)
    .where(eq(institutions.id, institutionId))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND", "Institution not found.");
  if (row.gradeScale) {
    try {
      return { scale: validateScale(row.gradeScale), isCustom: true };
    } catch {
      /* fall through to the default */
    }
  }
  return { scale: [...DEFAULT_GRADE_SCALE], isCustom: false };
}

/** Pass null to go back to the default scale. */
export async function setGradeScale(
  tx: Tx,
  a: { institutionId: string; actorUserId: string },
  bands: readonly GradeBand[] | null,
) {
  const next = bands ? validateScale(bands) : null;
  const updated = await tx
    .update(institutions)
    .set({ gradeScale: next })
    .where(eq(institutions.id, a.institutionId))
    .returning({ id: institutions.id });
  if (updated.length !== 1) throw new DomainError("NOT_FOUND", "Institution not found.");
  await recordAudit(tx, {
    institutionId: a.institutionId,
    actorUserId: a.actorUserId,
    action: "grade_scale.updated",
    entityType: "institution",
    entityId: a.institutionId,
    metadata: { scale: next ? formatScaleText(next).replace(/\n/g, ", ") : "default" },
  });
}
