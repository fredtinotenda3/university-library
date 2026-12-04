import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/platform/db/client";

export const dynamic = "force-dynamic";

/** Readiness: the database answers for the application role. Failure details go to the logs, not the response. */
export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[health] database check failed", error);
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
