import "server-only";
import { serverEnv } from "@/platform/config/server-env";
import { sendEmail } from "@/platform/notifications/email";

/** The public address of the site, from configuration only. Never derived from the request, so a forged Host header cannot poison e-mailed links. */
export function siteUrl(): string | null {
  const base = serverEnv().NEXT_PUBLIC_PROD_API_ENDPOINT;
  return base ? base.replace(/\/+$/, "") : null;
}

/** Sends a mail. In development, with no mail service configured, prints the link so the flow can still be tried. */
export async function deliver(to: string, mail: { subject: string; html: string }, devLink?: string): Promise<boolean> {
  const sent = await sendEmail({ to, ...mail });
  if (!sent && devLink && serverEnv().NODE_ENV !== "production") console.info(`[email:dev] ${mail.subject} -> ${to}: ${devLink}`);
  return sent;
}

/** True when links can be built and the mail queue is configured. Checked BEFORE anything is recorded as "sent". */
export function mailReady(): boolean {
  const env = serverEnv();
  return Boolean(siteUrl() && env.QSTASH_TOKEN && env.RESEND_TOKEN);
}

/** Sends many mails, ten at a time. Returns how many were queued and how many were not; never throws. */
export async function deliverMany(items: { to: string; mail: { subject: string; html: string } }[]): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  for (let i = 0; i < items.length; i += 10) {
    const results = await Promise.all(items.slice(i, i + 10).map((m) => sendEmail({ to: m.to, ...m.mail })));
    sent += results.filter(Boolean).length;
  }
  return { sent, failed: items.length - sent };
}
