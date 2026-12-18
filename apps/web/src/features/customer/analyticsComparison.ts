import { AnalyticsReportSchema, type AnalyticsRange } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";

export type AnalyticsReport = ReturnType<typeof AnalyticsReportSchema.parse>;
export type PreviousPeriod = NonNullable<AnalyticsReport["previousPeriod"]>;

/**
 * Loads one website's analytics report. Daily buckets ("detailed") are always requested so the traffic chart can be
 * compared day by day with the previous period; the API picks coarser buckets for Year and All time by itself.
 */
export async function fetchWebsiteAnalytics(websiteId: string, range: AnalyticsRange, signal?: AbortSignal): Promise<AnalyticsReport> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/analytics`, { params: { range, mode: "detailed" }, signal });
  return AnalyticsReportSchema.parse(response.data.data);
}

export type PeriodChange =
  | { kind: "change"; percent: number; direction: "up" | "down" | "flat" }
  | { kind: "new" }          // nothing in the previous period, something now
  | { kind: "none" }         // nothing in either period
  | { kind: "insufficient"; since: string | null } // tracking started inside or after the previous period
  | { kind: "unavailable" }; // the range has no previous period (Year, All time) or the report has none

/** True when recorded events cover the whole previous period, so a comparison with it is meaningful. */
export function previousPeriodIsComplete(previous: PreviousPeriod | undefined): previous is PreviousPeriod {
  return Boolean(previous && previous.trackingStartedAt && previous.trackingStartedAt <= previous.from);
}

export function periodChange(current: number, previous: PreviousPeriod | undefined, previousValue: number | undefined): PeriodChange {
  if (!previous || previousValue === undefined) return { kind: "unavailable" };
  if (!previous.trackingStartedAt) return current > 0 ? { kind: "insufficient", since: null } : { kind: "none" };
  const trackingStartedAt = previous.trackingStartedAt;
  if (!previousPeriodIsComplete(previous)) return { kind: "insufficient", since: trackingStartedAt };
  if (previousValue === 0) return current === 0 ? { kind: "none" } : { kind: "new" };
  const percent = Math.round(((current - previousValue) / previousValue) * 100);
  return { kind: "change", percent: Math.abs(percent), direction: percent > 0 ? "up" : percent < 0 ? "down" : "flat" };
}

/** Sums several reports' comparisons; incomplete if any website's previous period is not fully covered. */
export function combinedPeriodChange(reports: AnalyticsReport[], value: (report: AnalyticsReport | PreviousPeriod) => number): { current: number; change: PeriodChange } {
  const current = reports.reduce((sum, report) => sum + value(report), 0);
  if (!reports.length || reports.some((report) => !report.previousPeriod)) return { current, change: { kind: "unavailable" } };
  const tracked = reports.filter((report) => report.previousPeriod!.trackingStartedAt);
  if (!tracked.length) return { current, change: current > 0 ? { kind: "insufficient", since: null } : { kind: "none" } };
  const incomplete = tracked.find((report) => !previousPeriodIsComplete(report.previousPeriod));
  if (incomplete) return { current, change: { kind: "insufficient", since: incomplete.previousPeriod!.trackingStartedAt } };
  const previous = tracked.reduce((sum, report) => sum + value(report.previousPeriod!), 0);
  const anyPrevious = tracked[0]!.previousPeriod!;
  return { current, change: periodChange(current, { ...anyPrevious, trackingStartedAt: anyPrevious.from }, previous) };
}

const formatUtcDate = (value: string, withYear = true) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
export const analyticsDate = (value: string) => formatUtcDate(value);
export const analyticsShortDate = (value: string) => formatUtcDate(value, false);

export function periodChangeText(change: PeriodChange, periodLabel: string): string {
  switch (change.kind) {
    case "change": return change.direction === "flat" ? `No change vs ${periodLabel}` : `${change.direction === "up" ? "Up" : "Down"} ${change.percent}% vs ${periodLabel}`;
    case "new": return `No visits in ${periodLabel}`;
    case "none": return "No visits in either period";
    case "insufficient": return change.since ? `Insufficient data · tracking began ${formatUtcDate(change.since)}` : "Insufficient data for a comparison";
    case "unavailable": return "Comparison unavailable for this range";
  }
}
