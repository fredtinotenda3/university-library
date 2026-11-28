# Open dependency advisories (from `npm audit --omit=dev`)

Reviewed during Milestone 2. Each is either unreachable from this code or has no fix published yet. Re-check on every dependency update.

| Advisory | Package path | Decision |
|---|---|---|
| Zod memory exhaustion on oversized constrained **arrays/sets/maps** (GHSA-mrhx-c7xc-m3w5, fixed only in zod 4) | `zod` 3.x (direct) | Not reachable: no schema here validates an array, set or map from user input, and request bodies are size-limited by the platform. Zod 4 is a breaking migration (form resolver typings); scheduled as its own change rather than rushed in with features. |
| PostCSS stringify XSS / file-read via `sourceMappingURL` (GHSA-qx2v-qp2m-jg93, GHSA-6g55-p6wh-862q) | `postcss` bundled inside `next` | Build-time CSS tooling processing our own stylesheets, not user input. Fixed by a Next.js release that bundles a newer PostCSS; none is available on 15.5 yet. |
| `uuid` buffer bounds check in v3/v5/v6 when a `buf` argument is passed (GHSA-w5hq-g745-h8pq) | `imagekit` 6.0.0 (latest) | We never call `uuid` directly. `imagekit` is already at its newest release, so no fix exists. |
| `imagekitio-next` -> `next` (moderate, same PostCSS issue) | `imagekitio-next` | No newer release. Same reasoning as the PostCSS row. |

`npm audit fix --force` is deliberately not used: it proposes downgrades (`imagekit@1.5.0`) and major jumps.
