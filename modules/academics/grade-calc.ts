/** Pure grading maths: no database, no framework, unit tested. */

export interface ScoredItem {
  /** null = no mark yet; the item is ignored. */
  score: number | null;
  max: number;
  weight: number;
}

/**
 * Weighted average of the marked items, as a percentage 0..100.
 * Items without a mark do not count, so a result reflects only what has been graded.
 * Returns null when nothing has been marked.
 */
export function weightedPercent(items: readonly ScoredItem[]): number | null {
  let weighted = 0;
  let weights = 0;
  for (const i of items) {
    if (i.score === null || !(i.max > 0) || !(i.weight > 0)) continue;
    weighted += (i.score / i.max) * i.weight;
    weights += i.weight;
  }
  return weights === 0 ? null : (weighted / weights) * 100;
}

export interface GradeBand {
  min: number;
  grade: string;
}

/** A generic default scale. Institutions with their own scale are a later, configurable step. */
export const DEFAULT_GRADE_SCALE: readonly GradeBand[] = [
  { min: 80, grade: "A" },
  { min: 70, grade: "B" },
  { min: 60, grade: "C" },
  { min: 50, grade: "D" },
  { min: 40, grade: "E" },
  { min: 0, grade: "U" },
];

export function gradeFor(percent: number | null, scale: readonly GradeBand[] = DEFAULT_GRADE_SCALE): string | null {
  if (percent === null) return null;
  const rounded = Math.round(percent * 10) / 10; // grade what the person sees
  const sorted = [...scale].sort((a, b) => b.min - a.min);
  return sorted.find((b) => rounded >= b.min)?.grade ?? null;
}

/** numeric(6,2) columns arrive as strings; convert once, never trust NaN. */
export function toScore(value: string | number | null): number | null {
  if (value === null) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export const percentLabel = (p: number | null) => (p === null ? "—" : `${Math.round(p * 10) / 10}%`);
