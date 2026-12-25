import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AnalyticsRangeSchema, type AnalyticsRange } from "@habesha/contracts";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { LockedAnalyticsPreview } from "@/features/customer/LockedAnalyticsPreview";
import { fetchWebsiteAnalytics, periodChange, type AnalyticsReport, type PeriodChange } from "@/features/customer/analyticsComparison";
import { canCompareTraffic, PeriodChangeLabel, TrafficComparisonChart, TrafficLegend } from "@/features/customer/AnalyticsComparisonUI";
import { CustomerPortalBarList, CustomerPortalButton, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader, CustomerPortalRating, CustomerPortalSegmented, CustomerPortalState } from "@/components/CustomerPortalUI";
import { CustomerSelect } from "@/components/CustomerSelect";
import { buttonClassName } from "@/components/ui/button";
import { cardClassName } from "@/components/ui/card";
import { ChartContainer, ChartTooltipContent, chartAxisTick, chartGridProps } from "@/components/ui/chart";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from "recharts";

const ranges: Array<{ value: AnalyticsRange; label: string }> = [{ value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "90d", label: "90 days" }, { value: "year", label: "Year" }, { value: "all", label: "All time" }];
const rangeDays: Partial<Record<AnalyticsRange, number>> = { "7d": 7, "30d": 30, "90d": 90 };
const weekdayLabels = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hourLabel = (hour: number) => `${hour === 0 ? 12 : hour > 12 ? hour - 12 : hour} ${hour < 12 ? "AM" : "PM"}`;
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
const shortDate = (value: string) => formatDate(value).replace(/, \d{4}$/u, "");
const views = (value: number) => `${value.toLocaleString()} ${value === 1 ? "view" : "views"}`;
const etb = (amount: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "ETB", maximumFractionDigits: 2 }).format(amount);

/** One joined card of KPI cells (hairline dividers between cells). */
function MetricStrip({ label, items, columns = "lg:grid-cols-4" }: { label: string; items: Array<{ label: string; value: string; hint: ReactNode }>; columns?: string }) {
  return <section aria-label={label} className={cardClassName({ padding: "none", className: `grid grid-cols-2 gap-px overflow-hidden bg-border ${columns}` })}>
    {items.map((item) => <div className="min-w-0 bg-card px-5 py-4 sm:px-6" key={item.label}><p className="text-[13px] font-medium text-muted-foreground">{item.label}</p><p className="mt-1.5 break-words text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-foreground sm:text-[26px]">{item.value}</p><div className="mt-1.5 text-xs leading-5 text-muted-foreground">{item.hint}</div></div>)}
  </section>;
}

/** Collapsed exact values for a chart, kept in the markup for screen readers and SSR. */
function ChartNumbers({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return <details className="group border-t border-border px-5 sm:px-6"><summary className="flex min-h-10 cursor-pointer list-none items-center text-[13px] font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">Show numbers</summary><dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 pb-3 text-[13px] sm:grid-cols-3">{rows.map((row) => <div className="flex justify-between gap-3" key={row.label}><dt className="text-muted-foreground">{row.label}</dt><dd className="font-medium tabular-nums text-foreground">{row.value}</dd></div>)}</dl></details>;
}

function TrafficCard({ report, intervalLabel, periodLabel }: { report: AnalyticsReport; intervalLabel: string; periodLabel?: string }) {
  const compare = canCompareTraffic(report);
  const previous = report.previousPeriod;
  const comparisonNote = !periodLabel ? undefined : compare ? `Dashed line: ${formatDate(previous!.from)} – ${formatDate(previous!.to)}` : previous ? "The previous period is not shown because visits were not recorded for all of it." : undefined;
  return <CustomerPortalCard padding="none">
    <CustomerPortalCardHead title="Traffic" description={<>{intervalLabel} page views · average {report.averageViewsPerDay.toFixed(1)} per day · {formatDate(report.from)} – {formatDate(report.to)}{comparisonNote && <span className="block">{comparisonNote}</span>}</>} actions={report.traffic.length ? <TrafficLegend compare={compare} currentLabel={periodLabel ? `Last ${periodLabel}` : "Page views"} previousLabel={periodLabel ? `Previous ${periodLabel}` : "Previous period"}/> : undefined}/>
    {report.traffic.length ? <TrafficComparisonChart report={report}/> : <p className="px-4 py-10 text-center text-sm text-muted-foreground">No traffic in this reporting period.</p>}
  </CustomerPortalCard>;
}

/** Bar chart where the busiest bar is brass and the rest are neutral. */
function BusiestCard({ title, description, ariaLabel, rows }: { title: string; description: string; ariaLabel: string; rows: Array<{ key: string; tick: string; tooltipDate: string; pageViews: number }> }) {
  const max = Math.max(0, ...rows.map((row) => row.pageViews));
  return <CustomerPortalCard className="flex flex-col" padding="none">
    <CustomerPortalCardHead title={title} description={description}/>
    <ChartContainer ariaLabel={ariaLabel} className="h-[210px] px-2 pb-2 pt-5 sm:h-[230px] sm:px-4">
      <BarChart accessibilityLayer data={rows} margin={{ left: 0, right: 8, top: 4 }}>
        <CartesianGrid {...chartGridProps}/>
        <XAxis axisLine={false} dataKey="tick" tickLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={6} tick={chartAxisTick}/>
        <YAxis axisLine={false} tickLine={false} tick={chartAxisTick} width={40} allowDecimals={false}/>
        <Tooltip cursor={{ fill: "var(--muted)" }} content={<ChartTooltipContent/>}/>
        <Bar dataKey="pageViews" name="Page views" radius={[14, 14, 5, 5]} maxBarSize={54}>{rows.map((row) => <Cell fill={max > 0 && row.pageViews === max ? "var(--chart-1)" : "var(--chart-2)"} key={row.key}/>)}</Bar>
      </BarChart>
    </ChartContainer>
    <div className="mt-auto"><ChartNumbers rows={rows.map((row) => ({ label: row.tooltipDate, value: row.pageViews.toLocaleString() }))}/></div>
  </CustomerPortalCard>;
}

function HighestRatedItems({ items }: { items: AnalyticsReport["highestRatedItems"] }) {
  return <CustomerPortalCard padding="none">
    <CustomerPortalCardHead title="Highest-rated items" description="Approved, visible menu-item reviews"/>
    {items.length ? <ol className="divide-y divide-border">{items.map((item, index) => <li className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm sm:px-6" key={`${item.categoryId}:${item.itemId}`}><span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-secondary-foreground">{index + 1}</span><span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.name}{!item.current && " (deleted)"}</span><span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px] text-muted-foreground"><CustomerPortalRating rating={item.averageRating}/><span className="font-semibold tabular-nums text-foreground">{item.averageRating.toFixed(1)}</span>({item.reviewCount} {item.reviewCount === 1 ? "review" : "reviews"})</span></li>)}</ol> : <div className="px-5 py-6 text-center sm:px-6"><p className="text-sm font-medium text-foreground">No ratings yet.</p><p className="mt-1 text-[13px] text-muted-foreground">Item ratings will appear here when customers review your menu items.</p></div>}
  </CustomerPortalCard>;
}

function MetricHint({ change, periodLabel, note }: { change: PeriodChange; periodLabel?: string; note: string }) {
  return <><PeriodChangeLabel change={change} className="text-xs" periodLabel={periodLabel ? `previous ${periodLabel}` : "previous period"}/><span className="mt-0.5 block">{note}</span></>;
}

function VisitorReport({ report, intervalLabel, periodLabel }: { report: AnalyticsReport; intervalLabel: string; periodLabel?: string }) {
  const previous = report.previousPeriod;
  const change = (current: number, previousValue: number | undefined) => periodChange(current, previous, previousValue);
  return <>
    {report.pageViews === 0 && <CustomerPortalState kind="empty" title="No visits recorded in this period">Your report is ready for new activity.</CustomerPortalState>}
    <MetricStrip label="Analytics summary" items={[
      { label: "Page views", value: report.pageViews.toLocaleString(), hint: <MetricHint change={change(report.pageViews, previous?.pageViews)} note="Recorded page visits" periodLabel={periodLabel}/> },
      { label: "Unique visitors (est.)", value: report.estimatedUniqueVisitors.toLocaleString(), hint: <MetricHint change={change(report.estimatedUniqueVisitors, previous?.estimatedUniqueVisitors)} note="An estimate, not an exact count of people" periodLabel={periodLabel}/> },
      { label: "Sessions", value: report.sessions.toLocaleString(), hint: <MetricHint change={change(report.sessions, previous?.sessions)} note="Visits in the selected period" periodLabel={periodLabel}/> },
      { label: "Menu item views", value: report.productMenuItemViews.toLocaleString(), hint: <MetricHint change={change(report.productMenuItemViews, previous?.productMenuItemViews)} note="Visits to menu-item detail pages" periodLabel={periodLabel}/> },
    ]}/>
    <TrafficCard intervalLabel={intervalLabel} periodLabel={periodLabel} report={report}/>
    <div className="grid gap-4 lg:grid-cols-2">
      <BusiestCard ariaLabel="Page views by weekday" description="Page views by UTC weekday · all seven days" rows={report.weekdayTraffic.map((item) => ({ key: String(item.weekday), tick: weekdayLabels[item.weekday - 1]!.slice(0, 3), tooltipDate: weekdayLabels[item.weekday - 1]!, pageViews: item.pageViews }))} title="Busiest days"/>
      <BusiestCard ariaLabel="Page views by hour of day" description="Page views by UTC hour · all 24 hours" rows={report.hourlyTraffic.map((item) => ({ key: String(item.hour), tick: hourLabel(item.hour).replace(" ", "").toLowerCase(), tooltipDate: `${hourLabel(item.hour)} UTC`, pageViews: item.pageViews }))} title="Busiest hours"/>
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <CustomerPortalCard padding="none"><CustomerPortalCardHead title="Most viewed menu items" description="Identifiable menu-item detail page views"/><CustomerPortalBarList emptyText="No menu-item views yet. Your list will appear as visitors explore your menu." rows={report.popularMenuItems.map((item) => ({ key: `${item.categoryId}:${item.itemId}`, label: `${item.name}${item.current ? "" : " (deleted)"}`, value: item.views }))} valueLabel={views}/></CustomerPortalCard>
      <CustomerPortalCard padding="none"><CustomerPortalCardHead title="Popular categories" description="Menu views by category"/><CustomerPortalBarList emptyText="No category views yet. Category insights will appear as visitors explore your menu." rows={report.popularCategories.map((item) => ({ key: item.categoryId, label: `${item.name}${item.current ? "" : " (deleted)"}`, value: item.views }))} valueLabel={views}/></CustomerPortalCard>
    </div>
    <HighestRatedItems items={report.highestRatedItems}/>
    <p className="text-xs leading-5 text-muted-foreground">All metrics use UTC dates. Visitor numbers are estimates, not exact people counts. Analytics are privacy-conscious summaries: IP addresses, raw user agents, and individual visitor histories are not collected.</p>
  </>;
}

function EcommerceAnalyticsPanel({ report, from, to }: { report: NonNullable<AnalyticsReport["ecommerce"]>; from: string; to: string }) {
  const statusLabels: Record<string, string> = { new: "New", confirmed: "Confirmed", fulfilled: "Fulfilled", cancelled: "Cancelled" };
  const gradientId = `orders-fill-${useId().replace(/:/gu, "")}`;
  const trend = report.orderTrend.map((bucket) => ({ ...bucket, tooltipDate: `${formatDate(bucket.date)}${bucket.endDate ? ` – ${formatDate(bucket.endDate)}` : ""}` }));
  return <>
    {report.totalOrders === 0 && <CustomerPortalState kind="empty" title="No orders in this period">Orders placed through the published store will appear in this report.</CustomerPortalState>}
    <MetricStrip columns="lg:grid-cols-3" label="E-commerce summary" items={[
      { label: "Total orders", value: report.totalOrders.toLocaleString(), hint: "All orders in the selected period, including cancelled orders." },
      { label: "Sales", value: etb(report.totalSales), hint: "Order totals excluding cancelled orders. This is not verified payment revenue." },
      { label: "Average order value", value: etb(report.averageOrderValue), hint: "Sales divided by non-cancelled orders." },
      { label: "Products sold", value: report.productsSold.toLocaleString(), hint: "Units in non-cancelled orders." },
      { label: "New orders", value: report.newOrders.toLocaleString(), hint: "Orders awaiting confirmation." },
      { label: "Fulfilled orders", value: report.fulfilledOrders.toLocaleString(), hint: "Orders marked fulfilled by the business." },
    ]}/>
    <CustomerPortalCard padding="none">
      <CustomerPortalCardHead title="Order trends" description={`Order count over time · ${formatDate(from)} – ${formatDate(to)} · UTC`} actions={<p className="text-right text-[13px] text-muted-foreground">Period sales <strong className="ml-1 font-semibold tabular-nums text-foreground">{etb(report.totalSales)}</strong></p>}/>
      {trend.some((bucket) => bucket.orders > 0) ? <ChartContainer ariaLabel={`Order trends from ${formatDate(from)} to ${formatDate(to)}`} className="h-[230px] px-2 pb-3 pt-5 sm:h-[260px] sm:px-4"><AreaChart accessibilityLayer data={trend} margin={{ left: 0, right: 8, top: 4 }}><defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22}/><stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0}/></linearGradient></defs><CartesianGrid {...chartGridProps}/><XAxis axisLine={false} dataKey="date" tickLine={false} tickMargin={8} interval={Math.max(0, Math.ceil(trend.length / 8) - 1)} tick={chartAxisTick} tickFormatter={shortDate}/><YAxis axisLine={false} tickLine={false} tick={chartAxisTick} width={40} domain={[0, "auto"]} allowDecimals={false}/><Tooltip cursor={{ stroke: "var(--border)" }} content={<ChartTooltipContent/>}/><Area dataKey="orders" name="Orders (including cancelled)" type="monotone" baseValue={0} fill={`url(#${gradientId})`} stroke="var(--chart-1)" strokeWidth={2}/></AreaChart></ChartContainer> : <p className="px-4 py-10 text-center text-sm text-muted-foreground">No orders in this reporting period.</p>}
    </CustomerPortalCard>
    <div className="grid gap-4 lg:grid-cols-2">
      <CustomerPortalCard padding="none"><CustomerPortalCardHead title="Orders by status" description="Order counts are separate from sales."/><dl className="divide-y divide-border">{report.statusCounts.map((item) => <div className="flex justify-between gap-3 px-5 py-2.5 text-sm sm:px-6" key={item.status}><dt className="text-muted-foreground">{statusLabels[item.status]}</dt><dd className="font-semibold tabular-nums text-foreground">{item.count.toLocaleString()}</dd></div>)}</dl></CustomerPortalCard>
      <CustomerPortalCard padding="none"><CustomerPortalCardHead title="Recent orders" description="Customer details are omitted from analytics."/>{report.recentOrders.length ? <ul className="divide-y divide-border">{report.recentOrders.map((order) => <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm sm:px-6" key={order.publicReference}><span><strong className="font-semibold text-foreground">{order.publicReference}</strong><small className="ml-2 text-[13px] text-muted-foreground">{statusLabels[order.status]} · {order.itemCount} units</small></span><span className="text-right"><strong className="block font-semibold tabular-nums text-foreground">{etb(order.total)}</strong><time className="text-xs text-muted-foreground" dateTime={order.createdAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(order.createdAt))}</time></span></li>)}</ul> : <p className="px-5 py-6 text-center text-sm text-muted-foreground sm:px-6">No orders in this period.</p>}</CustomerPortalCard>
    </div>
    <CustomerPortalCard padding="none"><CustomerPortalCardHead title="Best-selling products" description="Historical order-item snapshots; cancelled orders excluded."/>{report.productPerformance.length ? <div className="overflow-x-auto"><table className="portal-card-table w-full min-w-[26rem] text-left text-sm"><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="px-5 py-2.5 font-medium sm:px-6">Rank · Product</th><th className="px-3 py-2.5 text-right font-medium">Units</th><th className="px-5 py-2.5 text-right font-medium sm:px-6">Revenue</th></tr></thead><tbody>{report.productPerformance.map((item, index) => <tr className="border-b border-border last:border-0" key={item.productId ?? `${item.productName}-${index}`}><td className="px-5 py-2.5 sm:px-6" data-card-title=""><span className="mr-2 text-xs text-muted-foreground">{index + 1}</span>{item.productName}</td><td className="px-3 py-2.5 text-right tabular-nums" data-label="Units">{item.unitsSold.toLocaleString()}</td><td className="px-5 py-2.5 text-right font-semibold tabular-nums sm:px-6" data-label="Revenue">{etb(item.revenue)}</td></tr>)}</tbody></table></div> : <p className="px-5 py-6 text-center text-sm text-muted-foreground sm:px-6">No product sales in this period.</p>}</CustomerPortalCard>
    <p className="text-xs leading-5 text-muted-foreground">Order dates and reporting periods use UTC. Sales include non-cancelled orders only. Order creation does not verify payment; this system does not currently track payment status.</p>
  </>;
}

export function WebsiteAnalyticsPage() {
  const { websiteId = "" } = useParams(); const navigate = useNavigate(); const portal = useCustomerPortal(); const website = portal.dashboard?.websites.find((site) => site.id === websiteId); const ownerAccess = website?.membershipRole === "owner";
  const isEcommerce = website?.catalogTemplateId === "ecommerce-brutalist";
  const [range, setRange] = useState<AnalyticsRange>("30d"); const [data, setData] = useState<AnalyticsReport>(); const [error, setError] = useState(""); const [loading, setLoading] = useState(true); const [refreshVersion, setRefreshVersion] = useState(0); const lastRefresh = useRef(0); const requestedKey = useRef("");
  useEffect(() => { const refresh = () => { if (document.visibilityState !== "visible" || Date.now() - lastRefresh.current < 5000) return; lastRefresh.current = Date.now(); setRefreshVersion((version) => version + 1); }; const interval = window.setInterval(refresh, 60000); window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh); return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); }; }, []);
  useEffect(() => { if (portal.loading || !ownerAccess) { setLoading(false); setData(undefined); return; } let active = true; const requestKey = `${websiteId}:${range}`; if (requestedKey.current !== requestKey) { requestedKey.current = requestKey; setLoading(true); setData(undefined); } setError(""); void fetchWebsiteAnalytics(websiteId, range).then((report) => { if (active) setData(report); }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Analytics could not be loaded. Please try again."); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [websiteId, range, refreshVersion, portal.loading, ownerAccess]);
  if (portal.loading && !portal.dashboard) return <CustomerPortalState kind="loading" title="Checking website access"/>;
  if (portal.dashboardError || !portal.dashboard) return <CustomerPortalState kind="error" title="Website analytics unavailable">{portal.dashboardError ?? "Your website access could not be checked."}<div><CustomerPortalButton className="mt-3" onClick={portal.retry} type="button" variant="outline">Try again</CustomerPortalButton></div></CustomerPortalState>;
  if (!ownerAccess) return <CustomerPortalState kind="error" title="Website Owner access required">Analytics are available only to the website Owner.<div><Link className={buttonClassName({ variant: "secondary", className: "mt-3" })} to="/customer/analytics">All websites</Link></div></CustomerPortalState>;
  const ownedSites = portal.dashboard.websites.filter((site) => site.membershipRole === "owner");
  const siteName = website.businessName?.trim() || website.slug;
  const intervalLabel = data?.interval === "daily" ? "Daily" : data?.interval === "weekly" ? "Weekly" : data?.interval === "biweekly" ? "Every 14 days" : "Monthly";
  const controls = <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
    {ownedSites.length > 1 && <CustomerSelect ariaLabel="Website" className="w-full min-w-0 sm:w-56" onValueChange={(next) => { if (next !== websiteId) void navigate(`/customer/websites/${encodeURIComponent(next)}/analytics`); }} options={ownedSites.map((site) => ({ value: site.id, label: site.businessName?.trim() || site.slug }))} value={websiteId}/>}
    <CustomerPortalSegmented label="Analytics date range" onChange={(value) => setRange(AnalyticsRangeSchema.parse(value))} options={ranges} value={range}/>
  </div>;
  const header = <CustomerPortalPageHeader title="Analytics" description={isEcommerce ? `Orders and sales from ${siteName}’s online store.` : `How visitors use ${siteName}. Visitor numbers are estimates.`} actions={controls}/>;
  if (isEcommerce && !loading && !error && data) return <div className="space-y-5">{header}{data.ecommerce ? <EcommerceAnalyticsPanel report={data.ecommerce} from={data.from} to={data.to}/> : <CustomerPortalState kind="error" title="Store analytics unavailable">E-commerce order analytics could not be loaded.</CustomerPortalState>}</div>;
  return <div className="space-y-5">{header}{loading ? <CustomerPortalState kind="loading" title="Loading website analytics"/> : error ? <CustomerPortalState kind="error" title="Analytics unavailable">{error}<div><CustomerPortalButton className="mt-3" onClick={() => setRefreshVersion((version) => version + 1)} type="button" variant="outline">Retry</CustomerPortalButton></div></CustomerPortalState> : !data ? <CustomerPortalState kind="error" title="Analytics unavailable">We could not load this website’s analytics.</CustomerPortalState> : !data.enabled ? <LockedAnalyticsPreview from={data.from} to={data.to}/> : <VisitorReport intervalLabel={intervalLabel} periodLabel={rangeDays[range] ? `${rangeDays[range]} days` : undefined} report={data}/>}</div>;
}
