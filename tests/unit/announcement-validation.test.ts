import { describe, expect, it } from "vitest";
import { announcementSchema } from "@/lib/validations";
import { can } from "@/platform/auth/permissions";

describe("announcementSchema", () => {
  it("accepts a notice and treats a blank class as everyone", () => {
    const r = announcementSchema.parse({ classId: "", title: "  Term dates ", body: " Opens 5 Jan " });
    expect(r).toEqual({ classId: undefined, title: "Term dates", body: "Opens 5 Jan" });
  });
  it.each([
    [{ title: "A", body: "x" }, /Enter a title/],
    [{ title: "Okay", body: "   " }, /Write the notice/],
    [{ title: "Okay", body: "x".repeat(5001) }, /limited to 5000/],
    [{ title: "x".repeat(151), body: "x" }, /limited to 150/],
    [{ title: "Okay", body: "x", classId: "nope" }, /Invalid selection/],
  ])("rejects %j", (v, m) => {
    const r = announcementSchema.safeParse(v);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.success ? "" : r.error.issues)).toMatch(m);
  });
});

describe("announcements permission", () => {
  it("is for approved teachers and administrators only", () => {
    expect(can("TEACHER", "APPROVED", "announcements:post")).toBe(true);
    expect(can("ADMIN", "APPROVED", "announcements:post")).toBe(true);
    expect(can("MEMBER", "APPROVED", "announcements:post")).toBe(false);
    expect(can("LIBRARIAN", "APPROVED", "announcements:post")).toBe(false);
    expect(can("TEACHER", "PENDING", "announcements:post")).toBe(false);
  });
});
