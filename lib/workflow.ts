import "server-only";
import { Client as WorkflowClient } from "@upstash/workflow";
import { serverEnv } from "@/platform/config/server-env";

/** Lazily constructed so importing this module never requires secrets at build time. */
export function getWorkflowClient(): WorkflowClient | null {
  const { QSTASH_URL, QSTASH_TOKEN } = serverEnv();
  if (!QSTASH_TOKEN) return null;
  return new WorkflowClient({ baseUrl: QSTASH_URL, token: QSTASH_TOKEN });
}
