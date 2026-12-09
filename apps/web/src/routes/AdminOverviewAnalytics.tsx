import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltipContent, InteractiveDonutChart, pieChartColor } from "@/components/ui/chart";
import { fetchAdminPlatformAnalytics, type AdminPlatformAnalytics } from "@/features/admin/adminApi";
import { commercialPlanNames } from "./adminPricingModel";
import { RevenueDonutCard, RevenueTrendChart } from "./AdminRevenueCharts";
import { AdminAnalyticsRangeControls, adminAnalyticsRanges, type AdminAnalyticsRange, useAdminAnalyticsMinimumDate, utcAnalyticsToday } from "./AdminAnalyticsRangeControls";

type TrendPoint = AdminPlatformAnalytics["websites"]["trend"][number];
type WebsiteSummary = { total: number; active: number; suspended: number; expired: number };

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

function dateLabel(value: string, bucket: "day" | "month") {
  const date = new Date(value + "T00:00:00.000Z");
  return new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC",
    ...(bucket === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }),
  }).format(date);
}

export function AdminOverviewAnalytics({ websiteSummary, websitesLoading, websitesError, onRetryWebsites, onActiveSubscriptionsChange }: {
  websiteSummary?: WebsiteSummary;
  websitesLoading: boolean;
  websitesError?: string;
  onRetryWebsites: () => void;
  onActiveSubscriptionsChange?: (count?: number) => void;
}) {
  const [range, setRange] = useState<AdminAnalyticsRange>("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const { minimumDate, minimumDateLoading, minimumDateError, retryMinimumDate } = useAdminAnalyticsMinimumDate();
  const [analytics, setAnalytics] = useState<AdminPlatformAnalytics>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const today = utcAnalyticsToday();
  const invalidCustomRange = range === "custom" && Boolean(minimumDate && ((startDate && startDate < minimumDate) || (endDate && (endDate < (startDate || minimumDate) || endDate > today)) || (startDate && startDate > today)));
  const customRangeReady = range !== "custom" || Boolean(minimumDate && !minimumDateLoading && !minimumDateError && startDate && endDate && !invalidCustomRange);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    setAnalytics(undefined);
    if (!customRangeReady) {
      setLoading(false);
      onActiveSubscriptionsChange?.(undefined);
      return () => { live = false; };
    }
    const query = range === "custom" ? { range, startDate, endDate } : { range };
    void fetchAdminPlatformAnalytics(query)
      .then((result) => { if (live) { setAnalytics(result); onActiveSubscriptionsChange?.(result.subscriptions.essential + result.subscriptions.professional + result.subscriptions.businessPlus); } })
      .catch((cause: unknown) => { if (live) { setError(cause instanceof Error ? cause.message : "Platform analytics could not be loaded."); onActiveSubscriptionsChange?.(undefined); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [range, startDate, endDate, customRangeReady, retry, onActiveSubscriptionsChange]);

  return <section aria-labelledby="admin-platform-analytics-title" className="space-y-4">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.13em] text-muted-foreground">Platform trends</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight" id="admin-platform-analytics-title">Platform analytics</h2>
        <p className="mt-1 text-sm text-muted-foreground">Website and customer creation follow the selected UTC reporting period.</p>
      </div>
      <AdminAnalyticsRangeControls range={range} onRangeChange={setRange} startDate={startDate} onStartDateChange={setStartDate} endDate={endDate} onEndDateChange={setEndDate} minimumDate={minimumDate} minimumDateLoading={minimumDateLoading} minimumDateError={minimumDateError} onRetryMinimumDate={retryMinimumDate}/>
    </header>

    {range === "custom" && !customRangeReady && !minimumDateError && <p className={`text-sm ${invalidCustomRange ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground"}`} role={invalidCustomRange ? "alert" : "status"}>{invalidCustomRange ? "Select dates within the available range; the end date must be on or after the start date and no later than today." : "Choose a start date and end date to load this reporting period."}</p>}

    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
      <span>Platform analytics could not be loaded. {error}</span>
      <button className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold dark:border-rose-800" onClick={() => setRetry((value) => value + 1)} type="button">Retry</button>
    </div>}

    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <TrendCard title="Website growth" unit="website" data={analytics?.websites.trend ?? []} bucket={analytics?.period.bucket ?? "day"} loading={loading} error={Boolean(error)} empty="No websites were created in this reporting period."/>
      <TrendCard title="Customer growth" unit="customer" data={analytics?.customers.trend ?? []} bucket={analytics?.period.bucket ?? "day"} loading={loading} error={Boolean(error)} empty="No customers were created in this reporting period."/>
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <WebsiteStatusCard summary={websiteSummary} loading={websitesLoading} error={websitesError} onRetry={onRetryWebsites}/>
      <SubscriptionCards analytics={analytics} loading={loading} error={Boolean(error)}/>
    </div>

    <RevenueTrendChart rows={analytics?.revenue.trend ?? []} dateBuckets={analytics?.websites.trend ?? []} bucket={analytics?.period.bucket ?? "day"} loading={loading} error={Boolean(error)}/>
    <div className="grid min-w-0 gap-4 md:grid-cols-2">
      <RevenueDonutCard title="Revenue by plan" rows={analytics?.revenue.byPlan.map((row, index) => ({ key: `${row.plan}-${row.currency}-${index}`, name: planName(row.plan), currency: row.currency, amount: row.amount })) ?? []} loading={loading} error={Boolean(error)}/>
      <RevenueDonutCard title="Revenue by payment method" rows={analytics?.revenue.byMethod.map((row, index) => ({ key: `${row.method}-${row.currency}-${index}`, name: paymentMethodName(row.method), currency: row.currency, amount: row.amount })) ?? []} loading={loading} error={Boolean(error)}/>
    </div>

    {analytics && <p className="text-xs text-muted-foreground">Showing {adminAnalyticsRanges.find((option) => option.value === range)?.label.toLowerCase()} through {dateLabel(new Date(Date.parse(analytics.period.end) - 1).toISOString().slice(0, 10), analytics.period.bucket)} (UTC).</p>}
    <p className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2.5 text-xs leading-5 text-muted-foreground" role="note">
      Activity volume history is not available in the current analytics response, which includes only the latest 15 activity records rather than date-filtered counts. Recent events are listed below.
    </p>
  </section>;
}

function TrendCard({ title, unit, data, bucket, loading, error, empty }: {
  title: string;
  unit: "website" | "customer";
  data: TrendPoint[];
  bucket: "day" | "month";
  loading: boolean;
  error: boolean;
  empty: string;
}) {
  const valueKey = unit === "website" ? "websites" : "customers";
  const chartData = data.map((point) => ({
    date: point.date,
    value: point[valueKey],
    tooltipDate: dateLabel(point.date, bucket),
  }));
  const hasActivity = chartData.some((point) => point.value > 0);

  return <article className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h3 className="text-base font-semibold">{title}</h3>
    {loading ? <div aria-label={"Loading " + title.toLowerCase()} className="mt-4 h-52 animate-pulse rounded-xl bg-muted" role="status"/> :
      error ? <p className="mt-4 flex h-52 items-center justify-center rounded-xl bg-muted/50 px-4 text-center text-sm text-muted-foreground">Trend data is unavailable.</p> :
      !data.length || !hasActivity ? <p className="mt-4 flex h-52 items-center justify-center rounded-xl bg-muted/50 px-4 text-center text-sm text-muted-foreground">{!data.length ? "No historical data is available for this period." : empty}</p> :
      <div aria-label={title + " over time"} className="mt-3 h-52 min-w-0">
        <ChartContainer ariaLabel={title + " over time"} className="h-full">
          <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
            <XAxis axisLine={false} dataKey="date" minTickGap={24} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickFormatter={(value: string) => dateLabel(value, bucket)} tickLine={false}/>
            <YAxis allowDecimals={false} axisLine={false} domain={[0, "dataMax"]} tick={{ fill: "var(--muted-foreground)", fontSize: 10 }} tickLine={false} width={36}/>
            <Tooltip content={<ChartTooltipContent valueSuffix={unit}/>} cursor={false} wrapperStyle={{ zIndex: 50 }}/>
            <Area baseValue={0} dataKey="value" fill="var(--chart-1)" fillOpacity={0.3} name={title} stroke="var(--chart-1)" strokeWidth={2} type="monotone"/>
          </AreaChart>
        </ChartContainer>
      </div>}
  </article>;
}

function WebsiteStatusCard({ summary, loading, error, onRetry }: {
  summary?: WebsiteSummary;
  loading: boolean;
  error?: string;
  onRetry: () => void;
}) {
  const data = summary ? [
    { key: "active", name: "Active", value: summary.active, color: pieChartColor(0) },
    { key: "suspended", name: "Suspended", value: summary.suspended, color: pieChartColor(1) },
    { key: "expired", name: "Expired", value: summary.expired, color: pieChartColor(2) },
  ].filter((item) => item.value > 0) : [];
  const total = summary?.total ?? 0;

  return <article className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h3 className="text-base font-semibold">Website status distribution</h3>
    <p className="mt-1 text-xs text-muted-foreground">Current lifecycle states; every website appears once.</p>
    {loading ? <div aria-label="Loading website statuses" className="mt-4 h-52 animate-pulse rounded-xl bg-muted" role="status"/> :
      error ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200" role="alert"><p>Website statuses could not be loaded.</p><button className="mt-2 text-xs font-semibold underline" onClick={onRetry} type="button">Retry</button></div> :
      !summary || total === 0 ? <p className="mt-4 flex h-52 items-center justify-center rounded-xl bg-muted/50 px-4 text-center text-sm text-muted-foreground">No websites are available.</p> :
      <InteractiveDonutChart ariaLabel="Website status distribution" items={data} totalValue={total.toLocaleString()} totalLabel="websites" valueSuffix="website"/>}
  </article>;
}

function SubscriptionCards({ analytics, loading, error }: { analytics?: AdminPlatformAnalytics; loading: boolean; error: boolean }) {
  const rows = analytics ? [
    { name: "Essential", value: analytics.subscriptions.essential, key: "free" },
    { name: "Professional", value: analytics.subscriptions.professional, key: "basic" },
    { name: "Business Plus", value: analytics.subscriptions.businessPlus, key: "premium" },
  ] : [];
  return <section aria-labelledby="admin-overview-subscriptions" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div><h3 className="text-base font-semibold" id="admin-overview-subscriptions">Subscriptions by plan</h3><p className="mt-1 text-xs text-muted-foreground">Distinct customer accounts with an active plan today; event totals use the selected period.</p></div>
    {loading ? <div aria-label="Loading subscriptions" className="mt-4 grid gap-3 sm:grid-cols-3" role="status">{rows.length ? rows.map((row) => <div className="h-24 animate-pulse rounded-xl bg-muted" key={row.key}/>) : [0, 1, 2].map((key) => <div className="h-24 animate-pulse rounded-xl bg-muted" key={key}/>)}</div> : error ? <p className="mt-4 rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">Subscription totals are unavailable.</p> : <div className="mt-4 grid gap-3 sm:grid-cols-3">{rows.map((row) => <article className="rounded-xl border border-border/80 bg-background/50 p-4" key={row.key}><p className="text-xs font-medium text-muted-foreground">{row.name}</p><strong className="mt-2 block text-2xl font-semibold tabular-nums">{row.value.toLocaleString()}</strong></article>)}</div>}
  </section>;
}
