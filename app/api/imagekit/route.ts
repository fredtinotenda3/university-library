import { NextResponse } from "next/server";
import { getImageKit } from "@/platform/files/imagekit";
import { allow, clientIp } from "@/platform/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Upload credentials for the browser SDK. Reachable while signed out because
 * registration uploads an ID card, so it is throttled per IP. The tokens are
 * short-lived and single-use. Also restrict allowed file types, sizes and
 * folders in the ImageKit dashboard (Upload preferences).
 */
export async function GET() {
  if (!(await allow("upload", await clientIp()))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const res = NextResponse.json(getImageKit().getAuthenticationParameters());
  res.headers.set("Cache-Control", "no-store");
  return res;
}
