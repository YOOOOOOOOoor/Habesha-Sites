/**
 * Subscription periods use half-open intervals [start, end): the period is
 * active strictly before its end. Calendar arithmetic is performed in UTC so
 * its result does not depend on the server's local timezone or DST settings.
 */
export type CalendarBillingPeriod = "monthly" | "yearly" | "annual";

export function calculateBillingPeriodEnd(start: Date | string, period: string): Date {
  const startDate = new Date(start);
  if (!Number.isFinite(startDate.getTime())) throw new RangeError("Billing period start must be a valid timestamp.");

  const months = period === "monthly" ? 1 : period === "yearly" || period === "annual" ? 12 : undefined;
  if (months === undefined) throw new RangeError(`Unsupported calendar billing period: ${period}`);

  const year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth();
  const targetMonthIndex = month + months;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(startDate.getUTCDate(), lastDay);

  return new Date(Date.UTC(targetYear, targetMonth, day,
    startDate.getUTCHours(), startDate.getUTCMinutes(), startDate.getUTCSeconds(), startDate.getUTCMilliseconds()));
}
