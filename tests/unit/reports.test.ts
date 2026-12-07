import { describe, expect, it } from "vitest";
import { attendanceRate, collectionRate, lastMonths, overdueAmount } from "@/modules/reports/service";

describe("attendanceRate", () => {
  it("counts late as attended and leaves excused out", () => {
    expect(attendanceRate({ PRESENT: 8, LATE: 1, ABSENT: 1, EXCUSED: 5 })).toBe(90);
    expect(attendanceRate({ PRESENT: 1, LATE: 0, ABSENT: 2, EXCUSED: 0 })).toBe(33.3);
  });
  it("is null when nothing was counted", () => {
    expect(attendanceRate({ PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 4 })).toBeNull();
  });
});

describe("collectionRate", () => {
  it("is paid over charged, capped at 100, null with nothing charged", () => {
    expect(collectionRate(10000, 2500)).toBe(25);
    expect(collectionRate(10000, 15000)).toBe(100);
    expect(collectionRate(0, 100)).toBeNull();
  });
});

describe("overdueAmount", () => {
  it("is the part of the balance that is past due, never more than the balance, never negative", () => {
    expect(overdueAmount(5000, 8000)).toBe(5000);
    expect(overdueAmount(5000, 2000)).toBe(2000);
    expect(overdueAmount(5000, 0)).toBe(0);
    expect(overdueAmount(-300, 100)).toBe(0);
  });
});

describe("lastMonths", () => {
  it("lists six month starts ending with the current month, across a year end", () => {
    expect(lastMonths("2026-03-17")).toEqual(["2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01", "2026-03-01"]);
    expect(lastMonths("2026-12-31", 2)).toEqual(["2026-11-01", "2026-12-01"]);
  });
});
