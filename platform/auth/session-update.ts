/**
 * Pure and edge-safe (imported by auth.config.ts, which middleware loads).
 *
 * Auth.js lets the CLIENT call `update()` too, so a value arriving here is
 * UNTRUSTED. It is only a hint about which institution to act in: every request
 * re-checks the membership against the database (platform/auth/context.ts), so a
 * forged id for an institution the person does not belong to resolves to "no
 * access". We still refuse anything that is not a UUID so junk never enters the token.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function institutionFromSessionUpdate(session: unknown): string | undefined {
  const id = (session as { user?: { institutionId?: unknown } } | null | undefined)?.user?.institutionId;
  return typeof id === "string" && UUID_RE.test(id) ? id : undefined;
}
