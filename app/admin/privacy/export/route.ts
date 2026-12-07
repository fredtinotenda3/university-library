import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { allow } from "@/platform/security/rate-limit";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { DomainError } from "@/platform/errors";
import { exportMemberData } from "@/modules/privacy/service";

export const dynamic = "force-dynamic";

/** One person's data for an administrator answering a request from them (or their parent). Logged in the activity log. */
export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!can(ctx.role, ctx.status, "privacy:manage")) return NextResponse.json({ error: "You do not have access." }, { status: 403 });
  if (!(await allow("mutation", ctx.userId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get("membershipId"));
  if (!id.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const data = await withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
      exportMemberData(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, id.data),
    );
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="member-data.json"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if (error instanceof DomainError) return NextResponse.json({ error: error.message }, { status: error.code === "NOT_FOUND" ? 404 : 400 });
    console.error("[privacy-export]", error);
    return NextResponse.json({ error: "Export failed." }, { status: 500 });
  }
}
