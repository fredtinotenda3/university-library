import "server-only";
import { redirect } from "next/navigation";
import { getAuthContext } from "@/platform/auth/context";

/**
 * For sign-in and sign-up pages: leave only when the session is VALID against
 * the database (same check as the member area). A bare cookie is not enough: a
 * stale one would otherwise bounce between /sign-in and /.
 */
export async function redirectIfSignedIn(to = "/") {
  if (await getAuthContext()) redirect(to);
}
