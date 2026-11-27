import NextAuth from "next-auth";
import authConfig from "@/auth.config";

// Edge-safe instance: reads the session cookie only, never touches the database.
export default NextAuth(authConfig).auth;

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|images/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4)$).*)",
  ],
};
