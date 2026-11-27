type Raw = Record<string, string | string[] | undefined>;

export const one = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/** Positive integer page number from a query string; anything invalid becomes 1. */
export function pageParam(raw: Raw): number {
  const n = Number.parseInt(one(raw.page) ?? "1", 10);
  return Number.isFinite(n) && n > 0 && n < 100_000 ? n : 1;
}

export function oneOf<T extends string>(v: string | undefined, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}
