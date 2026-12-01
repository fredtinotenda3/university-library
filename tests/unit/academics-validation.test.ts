import { describe, expect, it } from "vitest";
import { academicYearSchema, classSchema, subjectSchema } from "@/lib/validations";

const uuid = "0f3a1c7e-5b2d-4a6e-9c1f-8d7e6f5a4b3c";

describe("academicYearSchema", () => {
  const ok = { name: "2026", startDate: "2026-01-12", endDate: "2026-12-04" };
  it("accepts valid input and treats a missing checkbox as false", () => {
    expect(academicYearSchema.parse(ok).isCurrent).toBe(false);
    expect(academicYearSchema.parse({ ...ok, isCurrent: "true" }).isCurrent).toBe(true);
    expect(academicYearSchema.parse({ ...ok, isCurrent: "on" }).isCurrent).toBe(true);
  });
  it.each([
    [{ ...ok, endDate: "2026-01-12" }],
    [{ ...ok, endDate: "2025-12-04" }],
    [{ ...ok, startDate: "2026-02-30" }],
    [{ ...ok, startDate: "12/01/2026" }],
    [{ ...ok, name: "" }],
  ])("rejects %j", (v) => {
    expect(academicYearSchema.safeParse(v).success).toBe(false);
  });
});

describe("subjectSchema", () => {
  it("upper-cases the code", () => {
    expect(subjectSchema.parse({ code: " math101 ", name: "Maths" }).code).toBe("MATH101");
  });
  it.each(["a", "bad code", "x".repeat(33), "-lead"])("rejects code %j", (code) => {
    expect(subjectSchema.safeParse({ code, name: "Maths" }).success).toBe(false);
  });
});

describe("classSchema", () => {
  it("turns blank optional selects and capacity into undefined", () => {
    const v = classSchema.parse({ name: "Form 1A", academicYearId: uuid, subjectId: "", teacherMembershipId: "", capacity: "" });
    expect(v.subjectId).toBeUndefined();
    expect(v.teacherMembershipId).toBeUndefined();
    expect(v.capacity).toBeUndefined();
  });
  it("coerces capacity and bounds it", () => {
    expect(classSchema.parse({ name: "Form 1A", academicYearId: uuid, capacity: "30" }).capacity).toBe(30);
    for (const capacity of ["0", "2001", "1.5", "abc"]) {
      expect(classSchema.safeParse({ name: "Form 1A", academicYearId: uuid, capacity }).success).toBe(false);
    }
  });
  it("rejects non-UUID ids", () => {
    expect(classSchema.safeParse({ name: "Form 1A", academicYearId: "nope" }).success).toBe(false);
    expect(classSchema.safeParse({ name: "Form 1A", academicYearId: uuid, subjectId: "x" }).success).toBe(false);
  });
});

import { attendanceSchema } from "@/lib/validations";

describe("attendanceSchema", () => {
  const e = { membershipId: uuid, status: "PRESENT" };
  const base = { classId: uuid, date: "2026-03-18", entries: [e] };
  it("accepts a valid sheet and blanks empty notes", () => {
    expect(attendanceSchema.parse({ ...base, entries: [{ ...e, note: "  " }] }).entries[0]!.note).toBeUndefined();
  });
  it.each([
    [{ ...base, entries: [] }],
    [{ ...base, date: "2026-02-30" }],
    [{ ...base, entries: [{ ...e, status: "SLEEPING" }] }],
    [{ ...base, entries: [{ ...e, note: "x".repeat(256) }] }],
    [{ ...base, entries: Array.from({ length: 501 }, () => e) }],
    [{ ...base, classId: "nope" }],
  ])("rejects %#", (v) => {
    expect(attendanceSchema.safeParse(v).success).toBe(false);
  });
});
