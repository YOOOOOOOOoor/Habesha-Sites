import assert from "node:assert/strict";
import test from "node:test";
import { CAFE_DEFAULT_TIME_ZONE, cafeOpenStatus, cafeOpenStatusLabel, type CafeOpeningHours } from "./cafeOpenNow";

// East Africa Time is UTC+3 all year, so 05:00Z is 08:00 in Addis Ababa.
const at = (iso: string) => new Date(iso);
const week: CafeOpeningHours[] = [
  { day: "monday", opensAt: "07:00", closesAt: "20:00" },
  { day: "tuesday", opensAt: "07:00", closesAt: "20:00" },
  { day: "wednesday", closed: true },
  { day: "thursday", opensAt: "07:00", closesAt: "20:00" },
  { day: "friday", opensAt: "18:00", closesAt: "02:00" },
  { day: "saturday", opensAt: "09:00", closesAt: "15:00" },
];

test("open-now uses East Africa Time by default", () => {
  assert.equal(CAFE_DEFAULT_TIME_ZONE, "Africa/Addis_Ababa");
  // Monday 2026-12-14 05:00Z = 08:00 EAT: open. In UTC it would still be before opening.
  const status = cafeOpenStatus(week, at("2026-12-14T05:00:00Z"));
  assert.deepEqual(status, { today: "monday", isOpen: true, closesAt: "20:00" });
  assert.equal(cafeOpenStatusLabel(status!), "Open now · until 20:00");
});

test("before opening, after closing and the exact closing minute are closed", () => {
  assert.equal(cafeOpenStatusLabel(cafeOpenStatus(week, at("2026-12-14T03:59:00Z"))!), "Closed · opens 07:00");
  assert.equal(cafeOpenStatus(week, at("2026-12-14T04:00:00Z"))!.isOpen, true, "opens on the minute");
  assert.equal(cafeOpenStatus(week, at("2026-12-14T17:00:00Z"))!.isOpen, false, "closes on the minute");
  assert.equal(cafeOpenStatusLabel(cafeOpenStatus(week, at("2026-12-14T18:30:00Z"))!), "Closed · opens Tue 07:00");
});

test("closed days skip to the next opening day", () => {
  // Wednesday 2026-12-16 09:00 EAT: closed all day, next opening Thursday.
  const status = cafeOpenStatus(week, at("2026-12-16T06:00:00Z"))!;
  assert.equal(status.today, "wednesday");
  assert.equal(status.isOpen, false);
  assert.equal(cafeOpenStatusLabel(status), "Closed · opens Thu 07:00");
});

test("overnight hours stay open past midnight into the next day", () => {
  // Friday 2026-12-18 23:30 EAT and Saturday 01:30 EAT are inside Friday 18:00–02:00.
  assert.deepEqual(cafeOpenStatus(week, at("2026-12-18T20:30:00Z")), { today: "friday", isOpen: true, closesAt: "02:00" });
  assert.deepEqual(cafeOpenStatus(week, at("2026-12-18T22:30:00Z")), { today: "saturday", isOpen: true, closesAt: "02:00" });
  // Saturday 02:30 EAT: Friday's period is over and Saturday opens at 09:00.
  assert.equal(cafeOpenStatusLabel(cafeOpenStatus(week, at("2026-12-18T23:30:00Z"))!), "Closed · opens 09:00");
});

test("a missing weekday and missing hours are handled without inventing times", () => {
  // Sunday has no entry: closed, next opening Monday.
  assert.equal(cafeOpenStatusLabel(cafeOpenStatus(week, at("2026-12-20T09:00:00Z"))!), "Closed · opens Mon 07:00");
  assert.equal(cafeOpenStatus(undefined, at("2026-12-14T05:00:00Z")), undefined);
  assert.equal(cafeOpenStatus([], at("2026-12-14T05:00:00Z")), undefined);
  assert.equal(cafeOpenStatusLabel(cafeOpenStatus([{ day: "monday", closed: true }], at("2026-12-14T05:00:00Z"))!), "Closed");
});

test("another IANA time zone can be passed when a site has one", () => {
  // 05:00Z is 06:00 in Lagos (UTC+1): before Monday's 07:00 opening.
  assert.equal(cafeOpenStatus(week, at("2026-12-14T05:00:00Z"), "Africa/Lagos")!.isOpen, false);
});
