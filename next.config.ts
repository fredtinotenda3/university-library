import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Script-neutral CSP directives only: they stop framing, base-tag and form hijacking without touching Next.js inline scripts.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/**
 * Policy for scripts, styles, images and connections. It starts in REPORT-ONLY mode: the browser lists what it would have blocked in
 * the console but breaks nothing. Once a full click-through shows no violations, set CSP_ENFORCE=1 and redeploy to enforce it.
 * 'unsafe-inline' remains for scripts because Next.js inlines its bootstrap; a nonce-based policy is a later step (docs/runbooks/csp.md).
 */
const isDev = process.env.NODE_ENV !== "production";
const contentPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://ik.imagekit.io https://placehold.co https://m.media-amazon.com https://picsum.photos https://fastly.picsum.photos",
  "font-src 'self' data:",
  "media-src 'self' https://ik.imagekit.io",
  "connect-src 'self' https://upload.imagekit.io https://ik.imagekit.io",
  "worker-src 'self' blob:",
  "frame-src 'none'",
].join("; ");
if (process.env.CSP_ENFORCE === "1") {
  // One header, not two: the always-on directives plus the content policy.
  const base = securityHeaders.find((h) => h.key === "Content-Security-Policy")!;
  base.value = `${base.value}; ${contentPolicy}`;
} else {
  securityHeaders.push({ key: "Content-Security-Policy-Report-Only", value: contentPolicy });
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "placehold.co" },
      { protocol: "https", hostname: "m.media-amazon.com" },
      { protocol: "https", hostname: "ik.imagekit.io", port: "" },
      // Sample covers already stored in existing book rows.
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "fastly.picsum.photos" },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Type and lint errors now FAIL the build. They were previously ignored,
  // which is how broken code reached production unnoticed.
};

export default nextConfig;
