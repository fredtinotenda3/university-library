import { describe, expect, it } from "vitest";
import { DEFAULT_GRADE_SCALE, gradeFor, percentLabel, toScore, weightedPercent } from "@/modules/academics/grade-calc";

describe("weightedPercent", () => {
  it("averages by weight", () => {
    // 50/100 weight 1 and 90/100 weight 3 -> (0.5*1 + 0.9*3)/4 = 0.8
    expect(weightedPercent([{ score: 50, max: 100, weight: 1 }, { score: 90, max: 100, weight: 3 }])).toBeCloseTo(80);
  });
  it("normalises different maximums", () => {
    expect(weightedPercent([{ score: 8, max: 10, weight: 50 }, { score: 30, max: 60, weight: 50 }])).toBeCloseTo(65);
  });
  it("ignores unmarked items instead of counting them as zero", () => {
    expect(weightedPercent([{ score: 70, max: 100, weight: 50 }, { score: null, max: 100, weight: 50 }])).toBeCloseTo(70);
  });
  it("is null when nothing is marked, and a real zero is not null", () => {
    expect(weightedPercent([])).toBeNull();
    expect(weightedPercent([{ score: null, max: 100, weight: 1 }])).toBeNull();
    expect(weightedPercent([{ score: 0, max: 100, weight: 1 }])).toBe(0);
  });
  it("skips invalid maxima and weights rather than producing NaN or Infinity", () => {
    expect(weightedPercent([{ score: 5, max: 0, weight: 1 }, { score: 5, max: 10, weight: 0 }])).toBeNull();
  });
});

describe("gradeFor", () => {
  it.each([[100, "A"], [80, "A"], [79.9, "B"], [70, "B"], [60, "C"], [50, "D"], [40, "E"], [39.9, "U"], [0, "U"]])("%s -> %s", (p, g) => {
    expect(gradeFor(p)).toBe(g);
  });
  it("grades what is displayed (79.96 shows as 80%)", () => {
    expect(gradeFor(79.96)).toBe("A");
  });
  it("returns null for no result and honours a custom scale", () => {
    expect(gradeFor(null)).toBeNull();
    expect(gradeFor(55, [{ min: 50, grade: "Pass" }, { min: 0, grade: "Fail" }])).toBe("Pass");
    expect(DEFAULT_GRADE_SCALE[DEFAULT_GRADE_SCALE.length - 1]!.min).toBe(0);
  });
});

describe("toScore / percentLabel", () => {
  it("parses numeric strings and rejects junk", () => {
    expect(toScore("17.50")).toBe(17.5);
    expect(toScore(null)).toBeNull();
    expect(toScore("abc")).toBeNull();
  });
  it("formats", () => {
    expect(percentLabel(null)).toBe("—");
    expect(percentLabel(66.666)).toBe("66.7%");
  });
});
