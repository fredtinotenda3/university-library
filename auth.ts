import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import authConfig from "@/auth.config";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { memberships, users } from "@/database/schema";
import { allow } from "@/platform/security/rate-limit";

class RateLimited extends CredentialsSignin {
  code = "rate_limited";
}

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(72),
});

// Compared against when the e-mail is unknown so response time does not reveal
// whether an account exists.
const DUMMY_HASH =
  "$2a$12$gl6AgKdGpL72M5lDA8uXzeb2MsE.9xUDuU8czUHXCWiR57fuCST92";

export const { handlers, signIn, signOut, auth, unstable_update } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const { email, password } = parsed.data;

        const ip =
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        if (!(await allow("credentials", `${email}|${ip}`))) {
          throw new RateLimited();
        }

        const db = getDb();
        const [user] = await db
          .select()
          .from(users)
          .where(eq(users.email, email))
          .limit(1);

        // Invited people have a placeholder instead of a bcrypt hash until they set a password.
        // Compare against the dummy in that case too, so timing does not reveal such accounts.
        const hasRealHash = !!user && user.password.startsWith("$2");
        const valid = await compare(password, hasRealHash ? user.password : DUMMY_HASH);
        if (!user || !hasRealHash || !valid) return null;

        // Pick the institution to sign in to: an approved membership first,
        // then the oldest. (An institution switcher arrives with multi-tenancy.)
        const [membership] = await withTenant(
          db,
          // Institution is irrelevant for the self_read policy; only user_id matters.
          { institutionId: "00000000-0000-4000-8000-000000000000", userId: user.id },
          (tx) =>
            tx
              .select({
                institutionId: memberships.institutionId,
                status: memberships.status,
              })
              .from(memberships)
              .where(eq(memberships.userId, user.id))
              .orderBy(
                sql`(${memberships.status} = 'APPROVED') desc`,
                asc(memberships.createdAt),
              )
              .limit(1),
        );
        if (!membership) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.fullName,
          institutionId: membership.institutionId,
        };
      },
    }),
  ],
});
