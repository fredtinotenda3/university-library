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

/* --------------------------- Configurable scale --------------------------- */

export const MAX_SCALE_BANDS = 15;

/**
 * Checks a scale and returns it sorted from the highest band down. Throws an
 * Error with a message the person can act on.
 *  - 2..15 bands, each min a whole number 0..100, mins unique, one band starting at 0
 *    (so every percentage has a grade);
 *  - grades are 1-8 characters of letters, digits, + or -, unique ignoring case.
 */
export function validateScale(bands: readonly GradeBand[]): GradeBand[] {
  if (bands.length < 2) throw new Error("Add at least two grade bands.");
  if (bands.length > MAX_SCALE_BANDS) throw new Error(`Use at most ${MAX_SCALE_BANDS} grade bands.`);
  const mins = new Set<number>();
  const grades = new Set<string>();
  for (const b of bands) {
    if (!Number.isInteger(b.min) || b.min < 0 || b.min > 100) throw new Error(`"${b.min}" is not a whole number from 0 to 100.`);
    if (!/^[A-Za-z0-9+-]{1,8}$/.test(b.grade)) throw new Error(`Grade "${b.grade}" must be 1 to 8 letters, digits, + or -.`);
    if (mins.has(b.min)) throw new Error(`Two bands start at ${b.min}.`);
    if (grades.has(b.grade.toLowerCase())) throw new Error(`Grade "${b.grade}" is used twice.`);
    mins.add(b.min);
    grades.add(b.grade.toLowerCase());
  }
  if (!mins.has(0)) throw new Error("One band must start at 0 so that every mark has a grade.");
  return [...bands].sort((a, b) => b.min - a.min);
}

/** "80 A" per line (also accepts "80: A" and "80, A"). Blank lines are ignored. */
export function parseScaleText(text: string): GradeBand[] {
  const bands: GradeBand[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d{1,3})\s*[:,]?\s+(\S+)$/.exec(line);
    if (!m) throw new Error(`Cannot read "${line}". Write one band per line, like: 80 A`);
    bands.push({ min: Number(m[1]), grade: m[2]! });
  }
  return validateScale(bands);
}

export function formatScaleText(scale: readonly GradeBand[]): string {
  return [...scale].sort((a, b) => b.min - a.min).map((b) => `${b.min} ${b.grade}`).join("\n");
}
