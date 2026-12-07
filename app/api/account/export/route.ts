import { NextResponse } from "next/server";
import { getAuthContext } from "@/platform/auth/context";
import { allow } from "@/platform/security/rate-limit";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { exportMemberData } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";

/** The signed-in person's own data at the institution they are using, as a JSON download. */
export async function GET() {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!(await allow("mutation", ctx.userId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const data = await withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
    exportMemberData(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, ctx.membershipId),
  );
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-data.json"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
