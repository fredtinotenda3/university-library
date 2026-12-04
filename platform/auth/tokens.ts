import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { accountTokens, users } from "@/database/schema";
import type { Database } from "@/platform/db/types";

export type TokenPurpose = "INVITE" | "RESET";

/** How long a link works. Invites are for people who may open the mail days later; resets are short lived. */
export const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  INVITE: 7 * 24 * 60 * 60 * 1000,
  RESET: 60 * 60 * 1000,
};

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Issues a new link for a person and retires their earlier unused ones of the same kind.
 * Returns the secret, which exists only in the e-mailed link: the database holds its hash.
 */
export async function issueToken(db: Database, userId: string, purpose: TokenPurpose, now: Date = new Date()): Promise<string> {
  await db
    .update(accountTokens)
    .set({ usedAt: now })
    .where(and(eq(accountTokens.userId, userId), eq(accountTokens.purpose, purpose), isNull(accountTokens.usedAt)));
  const token = randomBytes(32).toString("base64url");
  await db.insert(accountTokens).values({
    userId,
    purpose,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS[purpose]),
  });
  return token;
}

/** Looks a link up without using it (to decide whether to show the form). */
export async function peekToken(db: Database, token: string, now: Date = new Date()): Promise<{ userId: string; purpose: TokenPurpose } | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .select({ userId: accountTokens.userId, purpose: accountTokens.purpose })
    .from(accountTokens)
    .where(and(eq(accountTokens.tokenHash, hashToken(token)), isNull(accountTokens.usedAt), gt(accountTokens.expiresAt, now)))
    .limit(1);
  return row ? { userId: row.userId, purpose: row.purpose as TokenPurpose } : null;
}

/**
 * Sets a new password with a valid link. The token is consumed by one atomic UPDATE ... RETURNING,
 * so two concurrent uses cannot both succeed. Every other open link for the person is retired too.
 * Returns false for an unknown, used or expired link.
 */
export async function consumeToken(db: Database, token: string, passwordHash: string, now: Date = new Date()): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  return db.transaction(async (tx) => {
    const [used] = await tx
      .update(accountTokens)
      .set({ usedAt: now })
      .where(and(eq(accountTokens.tokenHash, hashToken(token)), isNull(accountTokens.usedAt), gt(accountTokens.expiresAt, now)))
      .returning({ userId: accountTokens.userId });
    if (!used) return false;
    await tx.update(users).set({ password: passwordHash }).where(eq(users.id, used.userId));
    await tx
      .update(accountTokens)
      .set({ usedAt: now })
      .where(and(eq(accountTokens.userId, used.userId), isNull(accountTokens.usedAt)));
    return true;
  });
}
