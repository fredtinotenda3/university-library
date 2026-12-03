import { describe, expect, it } from "vitest";
import { slotSchema } from "@/lib/validations";
import { groupByDay } from "@/modules/academics/timetable";

const base = { classId: "6f1b0f62-5d1a-4d5e-9d63-884b658caf77", weekday: "1", startTime: "08:00", endTime: "08:40", room: "" };

describe("slotSchema", () => {
  it("accepts a valid slot and treats a blank room as none", () => {
    const r = slotSchema.parse(base);
    expect(r).toMatchObject({ weekday: 1, startTime: "08:00", endTime: "08:40" });
    expect(r.room).toBeUndefined();
  });
  it.each([
    [{ weekday: "0" }, /Choose a day/],
    [{ weekday: "8" }, /Choose a day/],
    [{ startTime: "8:00" }, /HH:MM/],
    [{ endTime: "24:00" }, /HH:MM/],
    [{ endTime: "08:00" }, /after the start/],
    [{ endTime: "07:59" }, /after the start/],
    [{ room: "x".repeat(61) }, /limited to 60/],
  ])("rejects %j", (patch, message) => {
    const res = slotSchema.safeParse({ ...base, ...patch });
    expect(res.success).toBe(false);
    expect(JSON.stringify(res.success ? "" : res.error.issues)).toMatch(message);
  });
});

describe("groupByDay", () => {
  it("groups by weekday, ordered, skipping empty days", () => {
    const mk = (weekday: number, startTime: string) => ({ id: `${weekday}${startTime}`, classId: "c", className: "C", subjectCode: null, subjectName: null, teacherName: null, weekday, startTime, endTime: "23:00", room: null });
    const g = groupByDay([mk(3, "08:00"), mk(1, "09:00"), mk(3, "10:00")]);
    expect(g.map((d) => [d.name, d.slots.length])).toEqual([["Monday", 1], ["Wednesday", 2]]);
  });
});
