import { z } from "zod";

/**
 * Validated server-side environment.
 *
 * Parsing is lazy and memoised: `next build` imports server modules without the
 * runtime secrets being present, so validation must not run at import time.
 * Every consumer goes through `serverEnv()`; nothing else reads process.env.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Runtime connection. Must be the restricted `ems_app` role in production so
  // that row level security is actually enforced (see docs/runbooks/rls.md).
  APP_DATABASE_URL: z.string().url().optional(),
  // Owner connection: migrations, seeding and break-glass scripts only.
  DATABASE_URL: z.string().url().optional(),

  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),

  DEFAULT_INSTITUTION_SLUG: z.string().min(1).default("default"),

  // Names used by the Upstash console / Vercel integration. The shorter names
  // from earlier versions of this project are still accepted.
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  UPSTASH_REDIS_URL: z.string().url().optional(),
  UPSTASH_REDIS_TOKEN: z.string().min(1).optional(),
  QSTASH_URL: z.string().url().optional(),
  QSTASH_TOKEN: z.string().min(1).optional(),
  RESEND_TOKEN: z.string().min(1).optional(),
  EMAIL_FROM: z.string().min(3).default("BookWise <onboarding@resend.dev>"),

  IMAGEKIT_PRIVATE_KEY: z.string().min(1),
  NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY: z.string().min(1),
  NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT: z.string().url(),

  NEXT_PUBLIC_PROD_API_ENDPOINT: z.string().url().optional(),
});

export type ServerEnv = z.infer<typeof schema> & {
  databaseUrlForApp: string;
  redisUrl: string;
  redisToken: string;
};

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;

  // A line like `RESEND_TOKEN=` in .env yields "", which means "not set".
  const raw = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ""),
  );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid server environment:\n${problems}`);
  }

  const env = parsed.data;
  const isProd = env.NODE_ENV === "production";

  if (isProd && !env.APP_DATABASE_URL) {
    throw new Error(
      "APP_DATABASE_URL is required in production. It must use the restricted ems_app role, otherwise row level security is bypassed.",
    );
  }

  const databaseUrlForApp = env.APP_DATABASE_URL ?? env.DATABASE_URL;
  if (!databaseUrlForApp) {
    throw new Error("Set APP_DATABASE_URL (or DATABASE_URL in development).");
  }
  if (!env.APP_DATABASE_URL) {
    console.warn(
      "[env] APP_DATABASE_URL is not set; falling back to DATABASE_URL. Row level security is NOT enforced for owner roles. Development only.",
    );
  }

  const redisUrl = env.UPSTASH_REDIS_REST_URL ?? env.UPSTASH_REDIS_URL;
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN ?? env.UPSTASH_REDIS_TOKEN;
  if (!redisUrl || !redisToken) {
    throw new Error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.");
  }

  cached = { ...env, databaseUrlForApp, redisUrl, redisToken };
  return cached;
}
