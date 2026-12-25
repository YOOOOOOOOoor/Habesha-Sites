import type { ReactNode } from "react";
import { AdminDelta, AdminKpiCell, AdminKpiStrip } from "@/components/admin/AdminUI";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { PageHeader, PanelHeader } from "@/components/ui/panel";
import { analyticsPaymentMethodName, analyticsPlanName } from "./AdminOverviewAnalytics";
import { CountTrendCard, RevenueBarsCard, RevenueDonutCard, RevenueTrendChart } from "./AdminRevenueCharts";
import { AdminAnalyticsCustomRangeNotice, AdminAnalyticsRangeControls, adminAnalyticsRangeLabel, useAdminAnalyticsPeriod } from "./AdminAnalyticsRangeControls";

const fmt = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
const money = (amount: number, currency: string) => new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 2 }).format(amount);
const formatUtcDate = (value: string | Date) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value));
const unavailableClassName = "m-4 rounded-control bg-surface-secondary p-4 text-sm text-muted-foreground sm:m-5";

export function AdminAnalyticsPage() {
  const period = useAdminAnalyticsPeriod();
  const { range, analytics: metrics, loading, error } = period;
  const comparisonByCurrency = metrics && Array.isArray(metrics.revenue.comparisonByCurrency) ? metrics.revenue.comparisonByCurrency : undefined;
  const paymentPerformance = metrics?.paymentPerformance;
  const cancellationsInPeriod = metrics?.subscriptions.cancellationsInPeriod;
  const newMetricsUnavailable = Boolean(metrics && (!comparisonByCurrency || !paymentPerformance || typeof cancellationsInPeriod !== "number"));
  const periodLabel = adminAnalyticsRangeLabel(range);
  const displayedPeriod = metrics ? `${formatUtcDate(metrics.period.start ?? metrics.period.end)} – ${formatUtcDate(new Date(Date.parse(metrics.period.end) - 86_400_000))} (UTC)` : "";

  return <div className="space-y-6">
    <PageHeader title="Platform Analytics" description="Business-wide customer, website, subscription and verified revenue metrics." actions={<AdminAnalyticsRangeControls {...period.controls}/>}/>
    <AdminAnalyticsCustomRangeNotice range={range} customRangeReady={period.customRangeReady} invalidCustomRange={period.invalidCustomRange} minimumDateError={period.minimumDateError}/>
    {metrics && <p className="-mt-3 text-xs leading-5 text-muted-foreground">Selected period: {displayedPeriod}. Total customer and website counts are lifetime totals; registrations, website creation, subscription events and revenue use this period.</p>}
    {newMetricsUnavailable && <p className="rounded-card border border-warning/30 bg-warning-soft p-4 text-sm text-warning" role="alert">The analytics response is missing one or more recent metrics. Refresh the API with the current analytics contract before relying on revenue comparison, payment performance, or cancellation counts.</p>}
    {error && <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert"><span>Analytics could not be loaded. {error}</span><button className={buttonClassName({ variant: "destructive", size: "sm" })} onClick={period.retry} type="button">Retry</button></div>}
    {loading && !metrics && <p className={cardClassName({ className: "text-sm text-muted-foreground" })} role="status">Loading platform analytics...</p>}
    {metrics && <>
      <AdminKpiStrip label="Customer and website totals">
        <AdminKpiCell label="Total customers (lifetime)" value={fmt(metrics.customers.total)} meta={`${fmt(metrics.customers.active)} active · ${fmt(metrics.customers.invited)} invited`}/>
        <AdminKpiCell label="New customers" value={fmt(metrics.customers.newInPeriod)} meta={periodLabel} spark={metrics.customers.trend.map((row) => row.customers)}/>
        <AdminKpiCell label="Total websites (lifetime)" value={fmt(metrics.websites.total)} meta={`${fmt(metrics.websites.published)} published · ${fmt(metrics.websites.unpublished)} unpublished`}/>
        <AdminKpiCell label="New websites" value={fmt(metrics.websites.createdInPeriod)} meta={`${fmt(metrics.websites.suspended)} currently suspended`} spark={metrics.websites.trend.map((row) => row.websites)}/>
      </AdminKpiStrip>

      <section aria-labelledby="admin-verified-revenue" className={cardClassName({ padding: "none", className: "overflow-hidden" })}>
        <PanelHeader id="admin-verified-revenue" title="Verified revenue" description="Approved customer payments and recorded cash receipts, grouped by currency. No price catalog estimates."/>
        {metrics.revenue.totalByCurrency.length ? <StatGrid columns="sm:grid-cols-3">
          <AdminKpiCell label="Verified payments" value={fmt(metrics.revenue.verifiedPayments)} meta={periodLabel}/>
          {metrics.revenue.totalByCurrency.map((item) => <AdminKpiCell key={item.currency} label="Revenue" value={money(item.amount, item.currency)} meta="Verified total"/>)}
          {metrics.revenue.averageByCurrency.map((item) => <AdminKpiCell key={`avg-${item.currency}`} label="Average per payment" value={money(item.amount, item.currency)} meta="Per verified payment"/>)}
        </StatGrid> : <StatGrid columns="grid-cols-1 sm:grid-cols-3">
          <AdminKpiCell label="Verified payments" value={fmt(metrics.revenue.verifiedPayments)} meta={periodLabel}/>
          <p className="bg-card px-5 py-4 text-sm text-muted-foreground sm:col-span-2 sm:px-6">No verified revenue in this period.</p>
        </StatGrid>}
      </section>

      <RevenueTrendChart rows={metrics.revenue.trend} dateBuckets={metrics.websites.trend} bucket={metrics.period.bucket} loading={false} error={false}/>

      <section aria-labelledby="admin-revenue-comparison" className={cardClassName({ padding: "none", className: "overflow-hidden" })}>
        <PanelHeader id="admin-revenue-comparison" title="Revenue comparison" description="Verified revenue by currency versus the immediately preceding period of equal length."/>
        {!comparisonByCurrency ? <p className={unavailableClassName}>Revenue comparison is unavailable because the analytics response omitted this metric.</p>
          : comparisonByCurrency.length ? <StatGrid columns={comparisonByCurrency.length === 1 ? "grid-cols-1" : comparisonByCurrency.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-3"}>{comparisonByCurrency.map((item) => <article className="min-w-0 bg-card px-5 py-4 sm:px-6" key={item.currency}>
            <p className="text-[13px] font-semibold text-muted-foreground">{item.currency}</p>
            <p className="mt-2 text-2xl font-bold tracking-[-0.03em] tabular-nums">{money(item.current, item.currency)}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
              {item.changePercent === null
                ? <AdminDelta direction="flat">{item.current > 0 ? "New revenue; no previous-period baseline" : "No previous-period baseline"}</AdminDelta>
                : <AdminDelta direction={item.changePercent > 0 ? "up" : item.changePercent < 0 ? "down" : "flat"}>{`${fmt(Math.abs(item.changePercent))}% ${item.changePercent > 0 ? "increase" : item.changePercent < 0 ? "decrease" : "change"}`}</AdminDelta>}
              <span className="tabular-nums">vs {money(item.previous, item.currency)} previous period</span>
            </div>
          </article>)}</StatGrid>
          : <p className={unavailableClassName}>No verified revenue in the current or previous period.</p>}
      </section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <RevenueBarsCard title="Revenue by plan" description="Share of verified revenue" rows={metrics.revenue.byPlan.map((row, index) => ({ key: `${row.plan}-${row.currency}-${index}`, name: analyticsPlanName(row.plan), currency: row.currency, amount: row.amount }))} loading={false} error={false}/>
        <RevenueDonutCard title="Revenue by payment method" rows={metrics.revenue.byMethod.map((row, index) => ({ key: `${row.method}-${row.currency}-${index}`, name: analyticsPaymentMethodName(row.method), currency: row.currency, amount: row.amount }))} loading={false} error={false}/>
      </section>

      <section className="grid min-w-0 gap-4 xl:grid-cols-2">
        <CountTrendCard title="Customer registrations" description="New customer accounts per period" data={metrics.customers.trend.map((row) => ({ date: row.date, value: row.customers }))} bucket={metrics.period.bucket} loading={false} error={false} empty="No customer registrations occurred during this period."/>
        <CountTrendCard title="Website creation" description="Websites created per period" data={metrics.websites.trend.map((row) => ({ date: row.date, value: row.websites }))} bucket={metrics.period.bucket} loading={false} error={false} empty="No websites were created during this period."/>
      </section>

      <section aria-labelledby="admin-payment-performance" className={cardClassName({ padding: "none", className: "overflow-hidden" })}>
        <PanelHeader id="admin-payment-performance" title="Payment performance" description={`Payment request counts for ${periodLabel}. Pending requests are grouped by submission date; approved and rejected requests by decision date. Approval rate is approved ÷ (approved + rejected).`}/>
        {!paymentPerformance ? <p className={unavailableClassName}>Payment performance is unavailable because the analytics response omitted this metric.</p> : <>
          <StatGrid columns="grid-cols-2 xl:grid-cols-4">
            <AdminKpiCell label="Pending payments" value={fmt(paymentPerformance.pending)} meta="Payment requests"/>
            <AdminKpiCell label="Approved payments" value={fmt(paymentPerformance.approved)} meta="Payment requests"/>
            <AdminKpiCell label="Rejected payments" value={fmt(paymentPerformance.rejected)} meta="Payment requests"/>
            <AdminKpiCell label="Payment approval rate" value={paymentPerformance.approvalRate === null ? "No decided payments" : `${fmt(paymentPerformance.approvalRate)}%`} meta="Pending requests excluded"/>
          </StatGrid>
          {paymentPerformance.pending + paymentPerformance.approved + paymentPerformance.rejected === 0 && <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground sm:px-6">No payment requests were submitted or decided during this period.</p>}
        </>}
      </section>

      <section aria-labelledby="admin-subscriptions" className={cardClassName({ padding: "none", className: "overflow-hidden" })}>
        <PanelHeader id="admin-subscriptions" title="Subscriptions" description="Distinct customer accounts with an active plan today; event totals use the selected period. Cancellation events count recorded cancellation schedules only."/>
        <StatGrid columns="grid-cols-3">{[
          { name: "Essential", key: "free", count: metrics.subscriptions.essential },
          { name: "Professional", key: "basic", count: metrics.subscriptions.professional },
          { name: "Business Plus", key: "premium", count: metrics.subscriptions.businessPlus },
        ].map((item) => <AdminKpiCell key={item.key} label={item.name} value={fmt(item.count)}/>)}</StatGrid>
        <dl className="grid gap-x-8 gap-y-2.5 border-t border-border px-5 py-4 text-sm sm:grid-cols-2 sm:px-6">{[["Paid subscriptions in grace", metrics.subscriptions.inGrace], ["Annual subscriptions expired", metrics.subscriptions.expiredAnnual], ["Business Plus manually deactivated", metrics.subscriptions.manuallyDeactivatedBusinessPlus], ["Annual subscriptions expiring in 30 days", metrics.subscriptions.approachingExpiration], ["Pending plan changes", metrics.subscriptions.pendingPlanChanges], ["Activations in period", metrics.subscriptions.activationsInPeriod], ["Renewals in period", metrics.subscriptions.renewalsInPeriod]].map(([label, value]) => <div className="flex justify-between gap-3" key={String(label)}><dt className="text-muted-foreground">{String(label)}</dt><dd className="font-semibold tabular-nums">{fmt(Number(value))}</dd></div>)}<div className="flex justify-between gap-3"><dt className="text-muted-foreground">Cancellation events in period</dt><dd className="font-semibold tabular-nums">{typeof cancellationsInPeriod === "number" ? fmt(cancellationsInPeriod) : "Unavailable"}</dd></div></dl>
      </section>
    </>}
  </div>;
}

/** Figures inside a card, separated by hairlines. */
function StatGrid({ columns, children }: { columns: string; children: ReactNode }) { return <div className={`grid gap-px bg-border ${columns}`}>{children}</div>; }
