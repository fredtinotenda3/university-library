const PLACEHOLDER = "placeholder.invalid";

/**
 * Turns a user-supplied `callbackUrl` into a same-site path, or undefined.
 * Prevents open redirects: only paths on this site are accepted, absolute URLs
 * only when their host equals the request's own host.
 */
export function safeRedirectPath(raw: string | undefined, host?: string | null): string | undefined {
  if (!raw || raw.length > 500) return undefined;
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return undefined; // control characters, backslash tricks

  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//");
  if (!absolute && !raw.startsWith("/")) return undefined;

  let url: URL;
  try {
    url = new URL(raw, `http://${PLACEHOLDER}`);
  } catch {
    return undefined;
  }
  if (absolute) {
    if (!host || (url.protocol !== "http:" && url.protocol !== "https:") || url.host !== host) return undefined;
  } else if (url.host !== PLACEHOLDER) {
    return undefined;
  }

  const path = url.pathname + url.search;
  // Never bounce back into the pages that would redirect again.
  if (/^\/(sign-in|sign-up)(\/|\?|$)/.test(path)) return undefined;
  return path;
}
