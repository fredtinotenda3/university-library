import "server-only";
import { serverEnv } from "@/platform/config/server-env";

/** Whether this deployment can send mail with working links (site address plus both mail tokens). For showing a warning, not for security. */
export function mailConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.NEXT_PUBLIC_PROD_API_ENDPOINT && env.QSTASH_TOKEN && env.RESEND_TOKEN);
}
