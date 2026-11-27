import { serve } from "@upstash/workflow/nextjs";
import { eq } from "drizzle-orm";
import { users } from "@/database/schema";
import { getDb } from "@/platform/db/client";
import { sendEmail } from "@/platform/notifications/email";
import {
  activeEmail,
  inactiveEmail,
} from "@/platform/notifications/templates";
import { z } from "zod";

const payloadSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(1).max(255),
});
type InitialData = z.infer<typeof payloadSchema>;

const DAY_SECONDS = 60 * 60 * 24;
const INACTIVE_AFTER_DAYS = 3;
const MAX_MONTHLY_CHECKS = 12; // bounded: the previous loop never terminated

async function isInactive(email: string): Promise<boolean> {
  const [user] = await getDb()
    .select({ last: users.lastActivityDate })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (!user?.last) return true;
  const days = (Date.now() - new Date(user.last).getTime()) / (DAY_SECONDS * 1000);
  return days > INACTIVE_AFTER_DAYS;
}

/**
 * Authenticity: the Upstash `serve` handler verifies the QStash signature using
 * QSTASH_CURRENT_SIGNING_KEY / QSTASH_NEXT_SIGNING_KEY, which must be set, and
 * reads QSTASH_URL / QSTASH_TOKEN from the environment.
 */
const handler = serve<InitialData>(
  async (context) => {
    const { email, fullName } = payloadSchema.parse(context.requestPayload);

    await context.sleep("wait-3-days", DAY_SECONDS * INACTIVE_AFTER_DAYS);

    for (let month = 1; month <= MAX_MONTHLY_CHECKS; month++) {
      const inactive = await context.run(`check-activity-${month}`, () =>
        isInactive(email),
      );
      await context.run(`nudge-${month}`, async () => {
        const mail = inactive ? inactiveEmail(fullName) : activeEmail(fullName);
        await sendEmail({ to: email, ...mail });
      });
      await context.sleep(`wait-month-${month}`, DAY_SECONDS * 30);
    }
  },
);

/**
 * Upstash only verifies the QStash signature when the signing keys are set; with
 * no keys it would accept ANY caller. Refuse to run unverified in production.
 */
export async function POST(request: Request) {
  if (
    process.env.NODE_ENV === "production" &&
    !(process.env.QSTASH_CURRENT_SIGNING_KEY && process.env.QSTASH_NEXT_SIGNING_KEY)
  ) {
    console.error("[workflow] QSTASH signing keys are not configured; refusing request");
    return new Response("Service unavailable", { status: 503 });
  }
  return handler.POST(request);
}
