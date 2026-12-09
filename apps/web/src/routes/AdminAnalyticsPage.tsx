import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import { fetchAdminPlatformAnalytics, type AdminPlatformAnalytics } from "@/features/admin/adminApi";
import { commercialPlanNames } from "./adminPricingModel";
import { RevenueDonutCard, RevenueTrendChart } from "./AdminRevenueCharts";
import { AdminAnalyticsRangeControls, type AdminAnalyticsRange, useAdminAnalyticsMinimumDate, utcAnalyticsToday } from "./AdminAnalyticsRangeControls";

const fmt = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
const money = (amount: number, currency: string) => new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 2 }).format(amount);
const formatUtcDate = (value: string | Date) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));

function planName(plan: string) {
  if (plan === "legacy_free") return "Legacy plan";
  return Object.hasOwn(commercialPlanNames, plan) ? commercialPlanNames[plan as keyof typeof commercialPlanNames] : plan;
}

function paymentMethodName(method: string) {
  if (method === "cbe") return "CBE";
  if (method === "telebirr") return "Telebirr";
  if (method === "cash") return "Cash";
  return method.replace(/[._]+/gu, " ").replace(/\s+/gu, " ").trim();
}

export function AdminAnalyticsPage() {
  const [range, setRange] = useState<AdminAnalyticsRange>("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const { minimumDate, minimumDateLoading, minimumDateError, retryMinimumDate } = useAdminAnalyticsMinimumDate();
  const [data, setData] = useState<AdminPlatformAnalytics>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const today = utcAnalyticsToday();
  const invalidCustomRange = range === "custom" && Boolean(minimumDate && ((startDate && startDate < minimumDate) || (endDate && (endDate < (startDate || minimumDate) || endDate > today)) || (startDate && startDate > today)));
  const customRangeReady = range !== "custom" || Boolean(minimumDate && !minimumDateLoading && !minimumDateError && startDate && endDate && !invalidCustomRange);

  useEffect(() => {
    let live = true;
    setError("");
    if (!customRangeReady) {
      setData(undefined);
      setLoading(false);
      return () => { live = false; };
    }
    setLoading(true);
    setData(undefined);
    const query = range === "custom" ? { range, startDate, endDate } : { range };
    void fetchAdminPlatformAnalytics(query)
      .then((value) => { if (live) setData(value); })
      .catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : "Platform analytics could not be loaded."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [range, retry, startDate, endDate, customRangeReady]);

  const metrics = data;
  const comparisonByCurrency = metrics && Array.isArray(metrics.revenue.comparisonByCurrency) ? metrics.revenue.comparisonByCurrency : undefined;
  const paymentPerformance = metrics?.paymentPerformance;
  const cancellationsInPeriod = metrics?.subscriptions.cancellationsInPeriod;
  const newMetricsUnavailable = Boolean(metrics && (!comparisonByCurrency || !paymentPerformance || typeof cancellationsInPeriod !== "number"));
  const periodLabel = range === "custom" ? "Custom range" : ({ "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", year: "Last year", all: "All time" } as const)[range];
  const displayedPeriod = metrics ? `${formatUtcDate(metrics.period.start ?? metrics.period.end)} \u2013 ${formatUtcDate(new Date(Date.parse(metrics.period.end) - 86_400_000))} (UTC)` : "";

  return <div className="space-y-6">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-medium text-primary">Platform</p><h1 className="mt-1 text-3xl font-semibold tracking-tight text-foreground">Platform Analytics</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Business-wide customer, website, subscription and verified revenue metrics.</p></div><AdminAnalyticsRangeControls range={range} onRangeChange={setRange} startDate={startDate} onStartDateChange={setStartDate} endDate={endDate} onEndDateChange={setEndDate} minimumDate={minimumDate} minimumDateLoading={minimumDateLoading} minimumDateError={minimumDateError} onRetryMinimumDate={retryMinimumDate}/></header>
    {range === "custom" && !customRangeReady && !minimumDateError && <p className={`text-sm ${invalidCustomRange ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground"}`} role={invalidCustomRange ? "alert" : "status"}>{invalidCustomRange ? "Select dates within the available range; the end date must be on or after the start date and no later than today." : "Choose a start date and end date to load this reporting period."}</p>}
    {metrics && <p className="text-xs text-muted-foreground">Selected period: {displayedPeriod}. Total customer and website counts are lifetime totals; registrations, website creation, subscription events and revenue use this period.</p>}
    {newMetricsUnavailable && <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100" role="alert">The analytics response is missing one or more recent metrics. Refresh the API with the current analytics contract before relying on revenue comparison, payment performance, or cancellation counts.</p>}
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert"><span>Analytics could not be loaded. {error}</span><button className="rounded-lg border border-rose-300 px-3 py-1.5 font-medium" onClick={() => setRetry((n) => n + 1)} type="button">Retry</button></div>}
    {loading && !metrics && <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground" role="status">Loading platform analytics...</p>}
    {metrics && <>
      <section aria-label="Customer and website totals" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
        ["Total customers (lifetime)", metrics.customers.total, `${fmt(metrics.customers.active)} active \u00b7 ${fmt(metrics.customers.invited)} invited`],
        ["New customers", metrics.customers.newInPeriod, periodLabel],
        ["Total websites (lifetime)", metrics.websites.total, `${fmt(metrics.websites.published)} published \u00b7 ${fmt(metrics.websites.unpublished)} unpublished`],
        ["New websites", metrics.websites.createdInPeriod, `${fmt(metrics.websites.suspended)} currently suspended`],
      ].map(([label, value, detail]) => <Metric key={String(label)} label={String(label)} value={Number(value)} detail={String(detail)}/>)}</section>

      <section className="grid gap-4 xl:grid-cols-2"><Trend title="Customer registrations" data={metrics.customers.trend.map((row) => ({ date: row.date, value: row.customers }))} bucket={metrics.period.bucket} empty="No customer registrations occurred during this period."/><Trend title="Website creation" data={metrics.websites.trend.map((row) => ({ date: row.date, value: row.websites }))} bucket={metrics.period.bucket} empty="No websites were created during this period."/></section>

      <section aria-labelledby="admin-verified-revenue" className="rounded-2xl border border-border bg-card p-5"><h2 className="font-semibold" id="admin-verified-revenue">Verified revenue</h2><p className="mt-1 text-xs text-muted-foreground">Approved customer payments and recorded cash receipts, grouped by currency. No price catalog estimates.</p><div className="mt-4 grid gap-3 sm:grid-cols-3"><Metric label="Verified payments" value={metrics.revenue.verifiedPayments} detail={periodLabel}/>{metrics.revenue.totalByCurrency.map((item) => <Metric key={item.currency} label="Revenue" value={money(item.amount, item.currency)} detail="Verified total"/>)}{metrics.revenue.averageByCurrency.map((item) => <Metric key={`avg-${item.currency}`} label="Average per payment" value={money(item.amount, item.currency)} detail="Per verified payment"/>)}{!metrics.revenue.totalByCurrency.length && <p className="rounded-xl bg-muted p-4 text-sm text-muted-foreground">No verified revenue in this period.</p>}</div></section>

      <section aria-labelledby="admin-revenue-comparison" className="rounded-2xl border border-border bg-card p-5"><h2 className="font-semibold" id="admin-revenue-comparison">Revenue comparison</h2><p className="mt-1 text-xs text-muted-foreground">Verified revenue by currency versus the immediately preceding period of equal length.</p>{!comparisonByCurrency ? <p className="mt-4 rounded-xl bg-muted p-4 text-sm text-muted-foreground">Revenue comparison is unavailable because the analytics response omitted this metric.</p> : comparisonByCurrency.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{comparisonByCurrency.map((item) => <article className="rounded-xl border border-border/80 bg-background/50 p-4" key={item.currency}><p className="text-xs font-medium text-muted-foreground">{item.currency}</p><p className="mt-2 text-lg font-semibold tabular-nums">{money(item.current, item.currency)}</p><p className="mt-1 text-xs text-muted-foreground">Current period</p><p className="mt-3 text-sm font-medium tabular-nums">{money(item.previous, item.currency)}</p><p className="mt-1 text-xs text-muted-foreground">Previous period</p><p className="mt-3 text-xs font-semibold">{item.changePercent === null ? item.current > 0 ? "New revenue; no previous-period baseline" : "No previous-period baseline" : `${fmt(Math.abs(item.changePercent))}% ${item.changePercent > 0 ? "increase" : item.changePercent < 0 ? "decrease" : "change"}`}</p></article>)}</div> : <p className="mt-4 rounded-xl bg-muted p-4 text-sm text-muted-foreground">No verified revenue in the current or previous period.</p>}</section>

      <section aria-labelledby="admin-payment-performance" className="rounded-2xl border border-border bg-card p-5"><h2 className="font-semibold" id="admin-payment-performance">Payment performance</h2><p className="mt-1 text-xs text-muted-foreground">Payment request counts for {periodLabel}. Pending requests are grouped by submission date; approved and rejected requests by decision date. Approval rate is approved ÷ (approved + rejected).</p>{!paymentPerformance ? <p className="mt-4 rounded-xl bg-muted p-4 text-sm text-muted-foreground">Payment performance is unavailable because the analytics response omitted this metric.</p> : <><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Pending payments" value={paymentPerformance.pending} detail="Payment requests"/><Metric label="Approved payments" value={paymentPerformance.approved} detail="Payment requests"/><Metric label="Rejected payments" value={paymentPerformance.rejected} detail="Payment requests"/><Metric label="Payment approval rate" value={paymentPerformance.approvalRate === null ? "No decided payments" : `${fmt(paymentPerformance.approvalRate)}%`} detail="Pending requests excluded"/></div>{paymentPerformance.pending + paymentPerformance.approved + paymentPerformance.rejected === 0 && <p className="mt-3 text-xs text-muted-foreground">No payment requests were submitted or decided during this period.</p>}</>}</section>

      <section aria-labelledby="admin-subscriptions" className="rounded-2xl border border-border bg-card p-5"><div><h2 className="font-semibold" id="admin-subscriptions">Subscriptions</h2><p className="mt-1 text-xs text-muted-foreground">Distinct customer accounts with an active plan today; event totals use the selected period. Cancellation events count recorded cancellation schedules only.</p></div><div className="mt-4 grid gap-3 sm:grid-cols-3">{[
        { name: "Essential", key: "free", count: metrics.subscriptions.essential },
        { name: "Professional", key: "basic", count: metrics.subscriptions.professional },
        { name: "Business Plus", key: "premium", count: metrics.subscriptions.businessPlus },
      ].map((item) => <article className="rounded-xl border border-border/80 bg-background/50 p-4" key={item.key}><p className="text-xs font-medium text-muted-foreground">{item.name}</p><strong className="mt-2 block text-2xl font-semibold tabular-nums">{fmt(item.count)}</strong></article>)}</div><dl className="mt-5 grid gap-x-6 gap-y-2 border-t border-border pt-4 text-sm sm:grid-cols-2">{[["Paid subscriptions in grace", metrics.subscriptions.inGrace], ["Annual subscriptions expired", metrics.subscriptions.expiredAnnual], ["Business Plus manually deactivated", metrics.subscriptions.manuallyDeactivatedBusinessPlus], ["Annual subscriptions expiring in 30 days", metrics.subscriptions.approachingExpiration], ["Pending plan changes", metrics.subscriptions.pendingPlanChanges], ["Activations in period", metrics.subscriptions.activationsInPeriod], ["Renewals in period", metrics.subscriptions.renewalsInPeriod]].map(([label, value]) => <div className="flex justify-between gap-3" key={String(label)}><dt className="text-muted-foreground">{String(label)}</dt><dd className="font-semibold tabular-nums">{fmt(Number(value))}</dd></div>)}<div className="flex justify-between gap-3"><dt className="text-muted-foreground">Cancellation events in period</dt><dd className="font-semibold tabular-nums">{typeof cancellationsInPeriod === "number" ? fmt(cancellationsInPeriod) : "Unavailable"}</dd></div></dl></section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-2"><RevenueDonutCard title="Revenue by plan" rows={metrics.revenue.byPlan.map((row, index) => ({ key: `${row.plan}-${row.currency}-${index}`, name: planName(row.plan), currency: row.currency, amount: row.amount }))} loading={false} error={false}/><RevenueDonutCard title="Revenue by payment method" rows={metrics.revenue.byMethod.map((row, index) => ({ key: `${row.method}-${row.currency}-${index}`, name: paymentMethodName(row.method), currency: row.currency, amount: row.amount }))} loading={false} error={false}/></section>

      <RevenueTrendChart rows={metrics.revenue.trend} dateBuckets={metrics.websites.trend} bucket={metrics.period.bucket} loading={false} error={false}/>

    </>}
  </div>;
}

function Metric({ label, value, detail }: { label: string; value: number | string; detail: string }) { return <article className="rounded-2xl border border-border bg-card p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{typeof value === "number" ? fmt(value) : value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></article>; }

function Trend({ title, data, bucket, empty }: { title: string; data: { date: string; value: number }[]; bucket: "day" | "month"; empty: string }) {
  const hasActivity = data.some((item) => item.value > 0);
  const dateLabel = (date: string) => new Intl.DateTimeFormat(undefined, { timeZone: "UTC", ...(bucket === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }) }).format(new Date(`${date}T00:00:00.000Z`));
  const chartData = data.map((item) => ({ ...item, tooltipDate: dateLabel(item.date) }));
  return <article className="rounded-2xl border border-border bg-card p-5"><h2 className="font-semibold">{title}</h2>{!data.length ? <p className="mt-5 flex h-36 items-center justify-center rounded-xl bg-muted px-4 text-center text-sm text-muted-foreground">No date buckets are available for this period.</p> : !hasActivity ? <p className="mt-5 flex h-36 items-center justify-center rounded-xl bg-muted px-4 text-center text-sm text-muted-foreground">{empty}</p> : <><p className="mt-3 text-[10px] text-muted-foreground">Activity count</p><div aria-label={`${title} trend`} className="mt-2 h-40 min-w-0 sm:h-44"><ChartContainer ariaLabel={`${title} trend`} className="h-full"><AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/><XAxis axisLine={false} dataKey="date" tickFormatter={dateLabel} tickLine={false} minTickGap={24} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}/><YAxis allowDecimals={false} axisLine={false} domain={[0, "dataMax"]} tickLine={false} width={38} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}/><Tooltip content={<ChartTooltipContent/>} cursor={false} wrapperStyle={{ zIndex: 50 }}/><Area baseValue={0} dataKey="value" fill="var(--chart-1)" fillOpacity={0.28} name={title} stroke="var(--chart-1)" strokeWidth={2} type="monotone"/></AreaChart></ChartContainer></div></>}</article>;
}
