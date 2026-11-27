import "server-only";
import { Client, resend } from "@upstash/qstash";
import { serverEnv } from "@/platform/config/server-env";

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Queues an e-mail through QStash (retried, durable) and Resend.
 * Callers must pass already-escaped HTML; use `escapeHtml` for any user data.
 * Returns false instead of throwing: e-mail trouble must never fail a request.
 */
export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<boolean> {
  const env = serverEnv();
  if (!env.QSTASH_TOKEN || !env.RESEND_TOKEN) {
    console.warn("[email] QSTASH_TOKEN/RESEND_TOKEN not set; skipping e-mail");
    return false;
  }
  try {
    const client = new Client({ token: env.QSTASH_TOKEN });
    await client.publishJSON({
      api: { name: "email", provider: resend({ token: env.RESEND_TOKEN }) },
      body: {
        from: env.EMAIL_FROM,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      },
    });
    return true;
  } catch (error) {
    console.error("[email] failed to queue message", error);
    return false;
  }
}
