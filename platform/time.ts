import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";

dayjs.extend(utc);
dayjs.extend(timezone);

/** Calendar date (YYYY-MM-DD) "today" in the institution's timezone. */
export function todayIn(tz: string, now: Date = new Date()): string {
  return dayjs(now).tz(tz).format("YYYY-MM-DD");
}

export function addDays(isoDate: string, days: number): string {
  return dayjs.utc(isoDate).add(days, "day").format("YYYY-MM-DD");
}

/** Whole days from `from` to `to` (negative when `to` is in the past). */
export function daysBetween(from: string, to: string): number {
  return dayjs.utc(to).diff(dayjs.utc(from), "day");
}

export function formatDate(isoDate: string): string {
  return dayjs.utc(isoDate).format("D MMM YYYY");
}

/** "5 Jan 2026, 14:07" in the institution's timezone. */
export function formatInZone(date: Date, tz: string): string {
  return dayjs(date).tz(tz).format("D MMM YYYY, HH:mm");
}

