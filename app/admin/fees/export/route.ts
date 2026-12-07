import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext } from "@/platform/auth/context";
import { can } from "@/platform/auth/permissions";
import { allow } from "@/platform/security/rate-limit";
import { getDb } from "@/platform/db/client";
import { withTenant } from "@/platform/db/tenant";
import { DomainError } from "@/platform/errors";
import { EXPORT_KINDS, feeExport } from "@/modules/fees/export";
import { toCsv } from "@/lib/csv";
import { todayIn } from "@/platform/time";

export const dynamic = "force-dynamic";

const query = z.object({
  kind: z.enum(EXPORT_KINDS),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** GET only reads, but it contains financial records: it authenticates, checks the permission in the database, and is rate limited. */
export async function GET(request: Request) {
  const ctx = await getAuthContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!can(ctx.role, ctx.status, "fees:export")) return NextResponse.json({ error: "You do not have access." }, { status: 403 });
  if (!(await allow("mutation", ctx.userId))) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  const url = new URL(request.url);
  const parsed = query.safeParse({
    kind: url.searchParams.get("kind") ?? undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  });
  if (!parsed.success) return NextResponse.json({ error: "Invalid export request." }, { status: 400 });

  try {
    const file = await withTenant(getDb(), { institutionId: ctx.institutionId, userId: ctx.userId }, (tx) =>
      feeExport(tx, { institutionId: ctx.institutionId, actorUserId: ctx.userId }, parsed.data.kind, { from: parsed.data.from, to: parsed.data.to, today: todayIn(ctx.timezone) }),
    );
    return new NextResponse(toCsv(file.rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof DomainError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("[fees-export]", error);
    return NextResponse.json({ error: "Export failed." }, { status: 500 });
  }
}
