import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/redirects";
import { institutionFromSessionUpdate } from "@/platform/auth/session-update";

const HOST = "app.example.com";

describe("safeRedirectPath (open-redirect protection)", () => {
  it.each([
    ["/join/eduvault", "/join/eduvault"],
    ["/admin/settings?tab=1", "/admin/settings?tab=1"],
    [`https://${HOST}/admin/audit`, "/admin/audit"],
    [`http://${HOST}/library?q=a`, "/library?q=a"],
  ])("accepts %s", (raw, expected) => {
    expect(safeRedirectPath(raw, HOST)).toBe(expected);
  });

  it.each([
    "//evil.com",
    "https://evil.com/x",
    `https://${HOST}.evil.com/x`,
    "javascript:alert(1)",
    "data:text/html,hi",
    "/\\evil.com",
    "\\\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "evil.com",
    "relative/path",
    "/sign-in?callbackUrl=/x",
    "/sign-up",
    "",
    "x".repeat(501),
  ])("rejects %j", (raw) => {
    expect(safeRedirectPath(raw, HOST)).toBeUndefined();
  });

  it("rejects absolute URLs when the host is unknown", () => {
    expect(safeRedirectPath("https://app.example.com/x", null)).toBeUndefined();
  });
  it("handles undefined", () => {
    expect(safeRedirectPath(undefined, HOST)).toBeUndefined();
  });
});

describe("institutionFromSessionUpdate (untrusted client hint)", () => {
  const id = "0f3a1c7e-5b2d-4a6e-9c1f-8d7e6f5a4b3c";
  it("accepts a UUID", () => {
    expect(institutionFromSessionUpdate({ user: { institutionId: id } })).toBe(id);
  });
  it.each([undefined, null, {}, { user: {} }, { user: { institutionId: 5 } }, { user: { institutionId: "'; drop table x;--" } }, { user: { institutionId: "default" } }])(
    "ignores %j",
    (v) => {
      expect(institutionFromSessionUpdate(v)).toBeUndefined();
    },
  );
});
