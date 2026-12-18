import { InteractiveDonutChart, pieChartColor } from "@/components/ui/chart";
import { cardClassName } from "@/components/ui/card";
import { PanelHeader } from "@/components/ui/panel";
import type { AdminPlatformAnalytics } from "@/features/admin/adminApi";
import { commercialPlanNames } from "./adminPricingModel";

type WebsiteSummary = { total: number; active: number; suspended: number; expired: number };

const placeholderClassName = "flex h-52 items-center justify-center rounded-control bg-surface-secondary px-4 text-center text-sm text-muted-foreground";

export function analyticsPlanName(plan: string) {
  if (plan === "legacy_free") return "Legacy plan";
  return Object.hasOwn(commercialPlanNames, plan) ? commercialPlanNames[plan as keyof typeof commercialPlanNames] : plan;
}

export function analyticsPaymentMethodName(method: string) {
  if (method === "cbe") return "CBE";
  if (method === "telebirr") return "Telebirr";
  if (method === "cash") return "Cash";
  return method.replace(/[._]+/gu, " ").replace(/\s+/gu, " ").trim();
}

/** Current website lifecycle states as a donut; every website appears once. */
export function WebsiteStatusCard({ summary, loading, error, onRetry }: {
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

  return <section className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader title="Website status distribution" description="Current lifecycle states; every website appears once."/>
    <div className="p-4 sm:p-5">
      {loading ? <div aria-label="Loading website statuses" className="h-52 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/> :
        error ? <div className="rounded-control border border-danger/30 bg-danger-soft p-4 text-sm text-danger" role="alert"><p>Website statuses could not be loaded.</p><button className="mt-2 text-xs font-semibold underline" onClick={onRetry} type="button">Retry</button></div> :
        !summary || total === 0 ? <p className={placeholderClassName}>No websites are available.</p> :
        <InteractiveDonutChart ariaLabel="Website status distribution" items={data} totalValue={total.toLocaleString()} totalLabel="websites" valueSuffix="websites"/>}
    </div>
  </section>;
}

/** Distinct customer accounts on each plan today, as a donut (prototype “Subscriptions by plan”). */
export function SubscriptionsByPlanCard({ analytics, loading, error, stackOnXl = false }: { analytics?: AdminPlatformAnalytics; loading: boolean; error: boolean; stackOnXl?: boolean }) {
  const rows = analytics ? [
    { key: "premium", name: "Business Plus", value: analytics.subscriptions.businessPlus, color: pieChartColor(0) },
    { key: "basic", name: "Professional", value: analytics.subscriptions.professional, color: pieChartColor(2) },
    { key: "free", name: "Essential", value: analytics.subscriptions.essential, color: pieChartColor(1) },
  ] : [];
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  return <section aria-labelledby="admin-overview-subscriptions" className={cardClassName({ padding: "none", className: "min-w-0 overflow-hidden" })}>
    <PanelHeader id="admin-overview-subscriptions" title="Subscriptions by plan" description="Customer accounts with an active plan today"/>
    <div className="p-4 sm:p-5">
      {loading ? <div aria-label="Loading subscriptions" className="h-52 animate-pulse rounded-control bg-muted motion-reduce:animate-none" role="status"/> :
        error || !analytics ? <p className={placeholderClassName}>Subscription totals are unavailable.</p> :
        total === 0 ? <p className={placeholderClassName}>No customer accounts have an active plan.</p> :
        <InteractiveDonutChart ariaLabel="Subscriptions by plan" items={rows.filter((row) => row.value > 0)} totalValue={total.toLocaleString()} totalLabel="accounts" valueSuffix="accounts" stackOnXl={stackOnXl}/>}
    </div>
  </section>;
}
