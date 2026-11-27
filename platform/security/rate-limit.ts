import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { headers } from "next/headers";
import { serverEnv } from "@/platform/config/server-env";

type Policy = "auth" | "credentials" | "upload" | "mutation";

const WINDOWS: Record<Policy, Parameters<typeof Ratelimit.slidingWindow>> = {
  auth: [8, "1 m"], // sign-in / sign-up attempts per IP
  credentials: [10, "10 m"], // attempts per e-mail address
  upload: [20, "10 m"],
  mutation: [60, "1 m"],
};

const limiters = new Map<Policy, Ratelimit>();

function limiter(policy: Policy): Ratelimit {
  let rl = limiters.get(policy);
  if (!rl) {
    const env = serverEnv();
    rl = new Ratelimit({
      redis: new Redis({
        url: env.UPSTASH_REDIS_URL,
        token: env.UPSTASH_REDIS_TOKEN,
      }),
      limiter: Ratelimit.slidingWindow(...WINDOWS[policy]),
      prefix: `ems:rl:${policy}`,
    });
    limiters.set(policy, rl);
  }
  return rl;
}

/**
 * First hop of x-forwarded-for. Behind Vercel this header is set by the
 * platform; if you self-host, make sure your proxy overwrites it.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown"
  );
}

/**
 * Returns false when the caller is over the limit.
 *
 * Fails OPEN if Redis is unreachable: a cache outage must not lock every
 * student out of the library. The failure is logged so it is visible in
 * monitoring. Revisit for high-risk endpoints once alerting exists.
 */
export async function allow(policy: Policy, key: string): Promise<boolean> {
  try {
    const { success } = await limiter(policy).limit(key);
    return success;
  } catch (error) {
    console.error(`[rate-limit] ${policy} check failed open`, error);
    return true;
  }
}
