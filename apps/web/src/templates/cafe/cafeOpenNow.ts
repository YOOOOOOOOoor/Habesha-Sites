import { useEffect, useState } from "react";

export type CafeWeekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";
export type CafeOpeningHours = { day: CafeWeekday; closed?: boolean; opensAt?: string; closesAt?: string };
export type CafeOpenStatus = {
  /** Weekday in the café's time zone. */
  today: CafeWeekday;
  isOpen: boolean;
  /** Closing time of the current opening period when open. */
  closesAt?: string;
  /** Next opening when closed. `day` equals `today` when it opens later today. */
  nextOpening?: { day: CafeWeekday; opensAt: string };
};

/** The platform has no per-site time zone yet, so every café is read in East Africa Time. */
export const CAFE_DEFAULT_TIME_ZONE = "Africa/Addis_Ababa";
export const cafeWeekdays: readonly CafeWeekday[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

function localClock(now: Date, timeZone: string): { day: CafeWeekday; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return { day: part("weekday").toLowerCase() as CafeWeekday, minute: (Number(part("hour")) % 24) * 60 + Number(part("minute")) };
}

function periodFor(hours: readonly CafeOpeningHours[], day: CafeWeekday) {
  const entry = hours.find((item) => item.day === day);
  if (!entry || entry.closed || !entry.opensAt || !entry.closesAt) return undefined;
  const opens = minutes(entry.opensAt);
  const closes = minutes(entry.closesAt);
  // A closing time at or before the opening time runs past midnight into the next day.
  return { opensAt: entry.opensAt, closesAt: entry.closesAt, opens, closes, overnight: closes <= opens };
}

/**
 * Works out whether a café is open from its saved opening hours. Pure, so it can be
 * tested with a fixed clock. Returns undefined when no opening hours are saved.
 */
export function cafeOpenStatus(hours: readonly CafeOpeningHours[] | undefined, now: Date, timeZone = CAFE_DEFAULT_TIME_ZONE): CafeOpenStatus | undefined {
  if (!hours?.length) return undefined;
  const { day, minute } = localClock(now, timeZone);
  const index = cafeWeekdays.indexOf(day);
  if (index < 0) return undefined;
  const yesterday = periodFor(hours, cafeWeekdays[(index + 6) % 7]!);
  if (yesterday?.overnight && minute < yesterday.closes) return { today: day, isOpen: true, closesAt: yesterday.closesAt };
  const current = periodFor(hours, day);
  if (current && minute >= current.opens && (current.overnight || minute < current.closes)) return { today: day, isOpen: true, closesAt: current.closesAt };
  if (current && minute < current.opens) return { today: day, isOpen: false, nextOpening: { day, opensAt: current.opensAt } };
  for (let offset = 1; offset <= 7; offset += 1) {
    const nextDay = cafeWeekdays[(index + offset) % 7]!;
    const next = periodFor(hours, nextDay);
    if (next) return { today: day, isOpen: false, nextOpening: { day: nextDay, opensAt: next.opensAt } };
  }
  return { today: day, isOpen: false };
}

/** Short, factual status line: "Open now · until 20:00", "Closed · opens 07:00", "Closed · opens Tue 07:00". */
export function cafeOpenStatusLabel(status: CafeOpenStatus): string {
  if (status.isOpen) return status.closesAt ? `Open now · until ${status.closesAt}` : "Open now";
  if (!status.nextOpening) return "Closed";
  const when = status.nextOpening.day === status.today ? "" : `${status.nextOpening.day.slice(0, 1).toUpperCase()}${status.nextOpening.day.slice(1, 3)} `;
  return `Closed · opens ${when}${status.nextOpening.opensAt}`;
}

/**
 * Client-only status. It stays undefined during server rendering and the first client
 * render, so hydration always matches, and refreshes every minute after mounting.
 */
export function useCafeOpenStatus(hours: readonly CafeOpeningHours[] | undefined, timeZone = CAFE_DEFAULT_TIME_ZONE): CafeOpenStatus | undefined {
  const [status, setStatus] = useState<CafeOpenStatus | undefined>(undefined);
  const key = JSON.stringify(hours ?? []);
  useEffect(() => {
    const update = () => setStatus(cafeOpenStatus(hours, new Date(), timeZone));
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
    // `key` tracks the hours by value so a new array with the same hours does not restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, timeZone]);
  return status;
}
