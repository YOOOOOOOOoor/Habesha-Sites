import { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { BaseSelect } from "@/components/ui/select";
import { fetchAdminPlatformAnalytics } from "@/features/admin/adminApi";
import "@/styles/adminAnalyticsCalendar.css";

export const adminAnalyticsRanges = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "year", label: "Last year" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom range" },
] as const;

export type AdminAnalyticsRange = typeof adminAnalyticsRanges[number]["value"];

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

export function useAdminAnalyticsMinimumDate() {
  const [minimumDate, setMinimumDate] = useState<string>();
  const [minimumDateLoading, setMinimumDateLoading] = useState(true);
  const [minimumDateError, setMinimumDateError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setMinimumDateLoading(true);
    setMinimumDateError(false);
    void fetchAdminPlatformAnalytics({ range: "all" })
      .then((analytics) => {
        if (live) setMinimumDate(analytics.period.start?.slice(0, 10) ?? utcToday());
      })
      .catch(() => { if (live) setMinimumDateError(true); })
      .finally(() => { if (live) setMinimumDateLoading(false); });
    return () => { live = false; };
  }, [retry]);

  return { minimumDate, minimumDateLoading, minimumDateError, retryMinimumDate: () => setRetry((value) => value + 1) };
}

export function AdminAnalyticsRangeControls({ range, onRangeChange, startDate, onStartDateChange, endDate, onEndDateChange, minimumDate, minimumDateLoading, minimumDateError, onRetryMinimumDate }: {
  range: AdminAnalyticsRange;
  onRangeChange: (range: AdminAnalyticsRange) => void;
  startDate: string;
  onStartDateChange: (date: string) => void;
  endDate: string;
  onEndDateChange: (date: string) => void;
  minimumDate?: string;
  minimumDateLoading: boolean;
  minimumDateError: boolean;
  onRetryMinimumDate: () => void;
}) {
  const today = utcToday();
  useEffect(() => {
    if (range !== "custom" || !minimumDate || minimumDateLoading || minimumDateError) return;
    if (!startDate) onStartDateChange(minimumDate);
    if (!endDate) onEndDateChange(today);
  }, [range, minimumDate, minimumDateLoading, minimumDateError, startDate, endDate, today, onStartDateChange, onEndDateChange]);

  return <div className="grid gap-3 sm:justify-items-end">
    <label className="grid gap-1 text-xs font-medium text-muted-foreground">Reporting period<BaseSelect ariaLabel="Analytics date range" onValueChange={(value) => {
      const nextRange = value as AdminAnalyticsRange;
      if (nextRange === "custom" && minimumDate && !minimumDateLoading && !minimumDateError) {
        if (!startDate) onStartDateChange(minimumDate);
        if (!endDate) onEndDateChange(today);
      }
      onRangeChange(nextRange);
    }} options={adminAnalyticsRanges.map((item) => ({ value: item.value, label: item.label }))} value={range}/></label>
    {range === "custom" && <div className="flex flex-wrap gap-3">
      <AdminAnalyticsDatePicker label="Start date" value={startDate} minimumDate={minimumDate} maximumDate={endDate || today} disabled={!minimumDate || minimumDateLoading || minimumDateError} onChange={onStartDateChange}/>
      <AdminAnalyticsDatePicker label="End date" value={endDate} minimumDate={startDate || minimumDate} maximumDate={today} disabled={!minimumDate || minimumDateLoading || minimumDateError} onChange={onEndDateChange}/>
      {minimumDateLoading && <p className="self-end text-xs text-muted-foreground" role="status">Finding earliest available data…</p>}
      {minimumDateError && <p className="self-end text-xs text-rose-700" role="alert">Could not determine the earliest available date. <button className="font-semibold underline" onClick={onRetryMinimumDate} type="button">Retry</button></p>}
    </div>}
  </div>;
}

function isoDate(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function dateParts(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return { year: year || new Date().getUTCFullYear(), month: (month || 1) - 1, day: day || 1 };
}

function prettyDate(value: string) {
  if (!value) return "Choose date";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(Date.UTC(year!, month! - 1, day!)));
}

function AdminAnalyticsDatePicker({ label, value, minimumDate, maximumDate, disabled, onChange }: {
  label: string;
  value: string;
  minimumDate?: string;
  maximumDate: string;
  disabled: boolean;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const base = dateParts(value || minimumDate || maximumDate);
  const [viewYear, setViewYear] = useState(base.year);
  const [viewMonth, setViewMonth] = useState(base.month);
  useEffect(() => {
    const next = dateParts(value || minimumDate || maximumDate);
    setViewYear(next.year);
    setViewMonth(next.month);
  }, [value, minimumDate, maximumDate]);

  const monthStart = Date.UTC(viewYear, viewMonth, 1);
  const firstWeekday = new Date(monthStart).getUTCDay();
  const dayCount = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  const cells = Array.from({ length: 42 }, (_, index) => index - firstWeekday + 1);
  const lowerYear = minimumDate ? dateParts(minimumDate).year : viewYear;
  const upperYear = dateParts(maximumDate).year;
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(monthStart));
  const setMonth = (year: number, month: number) => {
    const date = new Date(Date.UTC(year, month, 1));
    setViewYear(date.getUTCFullYear());
    setViewMonth(date.getUTCMonth());
  };

  return <div className="relative grid gap-1 text-xs font-medium text-muted-foreground">
    <span>{label}</span>
    <button aria-expanded={open} aria-label={`${label}: ${value ? prettyDate(value) : "choose date"}`} className="inline-flex min-h-10 min-w-40 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm font-normal text-foreground disabled:cursor-not-allowed disabled:opacity-60" disabled={disabled} onClick={() => setOpen((current) => !current)} type="button"><span>{prettyDate(value)}</span><CalendarDays aria-hidden="true" className="text-muted-foreground" size={15}/></button>
    {open && <div className="absolute right-0 top-full z-50 mt-2 w-[292px] rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl" role="dialog" aria-label={`${label} calendar`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <button aria-label="Previous month" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted disabled:opacity-40" disabled={isoDate(viewYear, viewMonth, 1) <= (minimumDate ?? "0000-01-01")} onClick={() => setMonth(viewYear, viewMonth - 1)} type="button"><ChevronLeft aria-hidden="true" size={16}/></button>
        <div className="flex min-w-0 items-center gap-1.5">
          <select aria-label="Calendar month" className="min-h-8 max-w-36 rounded-md border border-border bg-card px-2 text-xs text-foreground" onChange={(event) => setMonth(viewYear, Number(event.target.value))} value={viewMonth}>{Array.from({ length: 12 }, (_, month) => <option key={month} value={month}>{new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2020, month, 1)))}</option>)}</select>
          <select aria-label="Calendar year" className="min-h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground" onChange={(event) => setMonth(Number(event.target.value), viewMonth)} value={viewYear}>{Array.from({ length: Math.max(1, upperYear - lowerYear + 1) }, (_, index) => lowerYear + index).map((year) => <option key={year} value={year}>{year}</option>)}</select>
        </div>
        <button aria-label="Next month" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-muted disabled:opacity-40" disabled={isoDate(viewYear, viewMonth + 1, 1) > maximumDate} onClick={() => setMonth(viewYear, viewMonth + 1)} type="button"><ChevronRight aria-hidden="true" size={16}/></button>
      </div>
      <div aria-label={monthLabel} className="admin-analytics-calendar" role="grid">
        <div className="admin-analytics-calendar__row" role="row">{Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2020, 5, 7 + index))).slice(0, 2)).map((weekday, index) => <span aria-label={weekday} className="admin-analytics-calendar__weekday" key={`${weekday}-${index}`} role="columnheader">{weekday}</span>)}</div>
        {Array.from({ length: 6 }, (_, week) => <div className="admin-analytics-calendar__row" key={week} role="row">{cells.slice(week * 7, week * 7 + 7).map((day, index) => {
          const inMonth = day >= 1 && day <= dayCount;
          const date = inMonth ? isoDate(viewYear, viewMonth, day) : "";
          const outOfRange = !inMonth || Boolean(minimumDate && date < minimumDate) || date > maximumDate;
          return <button aria-label={inMonth ? prettyDate(date) : undefined} aria-selected={date === value} className="admin-analytics-calendar__day" disabled={outOfRange} key={index} onClick={() => { onChange(date); setOpen(false); }} role="gridcell" type="button">{inMonth ? day : ""}</button>;
        })}</div>)}
      </div>
    </div>}
  </div>;
}

export function utcAnalyticsToday() {
  return utcToday();
}
