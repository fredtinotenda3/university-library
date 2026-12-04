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
