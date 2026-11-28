import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe half of the Auth.js configuration. It is imported by middleware,
 * so it must not import the database, bcrypt or any Node-only module.
 */
const PUBLIC_PREFIXES = [
  "/sign-in",
  "/sign-up",
  "/join", // per-institution registration links: /join/<slug>
  "/too-fast",
  "/api/auth", // Auth.js endpoints
  "/api/imagekit", // upload token; needed at registration, throttled per IP in the handler
  "/api/workflows", // authenticated by the QStash signature, not a cookie
];

export default {
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 }, // 8 hours
  pages: { signIn: "/sign-in" },
  providers: [],
  trustHost: true,
  callbacks: {
    authorized({ auth, request }) {
      const { pathname } = request.nextUrl;
      const isPublic = PUBLIC_PREFIXES.some(
        (p) => pathname === p || pathname.startsWith(`${p}/`),
      );
      if (isPublic) return true;
      // Coarse gate only. Fine-grained authorization is enforced server-side
      // against the database (platform/auth/context.ts); middleware is never
      // the sole line of defence (see CVE-2025-29927).
      return !!auth?.user;
    },
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.institutionId = user.institutionId;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.institutionId = token.institutionId as string;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
