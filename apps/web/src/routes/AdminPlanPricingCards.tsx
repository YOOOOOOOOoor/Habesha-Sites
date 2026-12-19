import { useState } from "react";
import { BadgeCheck, Clock3, Pencil } from "lucide-react";
import type { PlanPricingAdmin, PlanKey } from "@habesha/contracts";
import { buildCommercialPlanCards, commercialPlanNames, recurringPriceForPeriod } from "./adminPricingModel.js";

type CommercialKey = Exclude<PlanKey, "legacy_free" | "test_plan">;
type HistoryRow = { id: string; planKey: PlanKey; period: string; previous: string | null; next: string; occurredAt: string; reason: string };

function amountText(amount: unknown, currency = "ETB") {
  if (typeof amount !== "number" && typeof amount !== "string") return "—";
  const parsed = Number(amount);
  if (!Number.isFinite(parsed)) return "—";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(parsed); }
  catch { return `${currency} ${parsed}`; }
}
function periodText(period: unknown): string {
  return period === "monthly" ? "Monthly · 1 month" : period === "annual" || period === "yearly" ? "Yearly · 12 months" : period === "manual" ? "Legacy manual record" : "Period not set";
}
function priceFields(value: unknown) {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  return { amount: row.amount, currency: typeof row.currency === "string" ? row.currency.trim() : "ETB", period: row.billingPeriod ?? row.billing_period };
}
function priceHistory(pricing: PlanPricingAdmin): HistoryRow[] {
  const events = pricing.audit.filter((event) => event.action === "created" || event.action === "updated").sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const used = new Set<string>();
  return events.filter(event => event.action === "created").flatMap(event => {
    const next = priceFields(event.newValue);
    if (!next || typeof next.period !== "string") return [];
    const previousEvent = [...events].reverse().find(candidate => {
      if (candidate.action !== "updated" || candidate.planKey !== event.planKey || used.has(candidate.id)) return false;
      const previous = priceFields(candidate.previousValue);
      const elapsed = Date.parse(event.occurredAt) - Date.parse(candidate.occurredAt);
      return previous?.period === next.period && elapsed >= 0 && elapsed < 60_000;
    });
    if (previousEvent) used.add(previousEvent.id);
    const previous = previousEvent ? priceFields(previousEvent.previousValue) : undefined;
    return [{ id: event.id, planKey: event.planKey, period: next.period, previous: previous ? amountText(previous.amount, previous.currency) : null, next: amountText(next.amount, next.currency), occurredAt: event.occurredAt, reason: event.reason }];
  }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function AdminPlanPricingCards({ pricing, onEdit, showHistory, onToggleHistory }: { pricing: PlanPricingAdmin; onEdit: (key: CommercialKey) => void; showHistory: boolean; onToggleHistory: () => void }) {
  const [period, setPeriod] = useState<"annual" | "monthly">("annual");
  const history = priceHistory(pricing);
  return <div className="space-y-7">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-[0.06em] text-brass">Subscriptions · Pricing</p><h2 className="mt-1 text-xl font-bold tracking-[-0.02em]">Pricing</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Manage plan prices, billing periods, and limited-time promotions.</p></div>
      <button className="inline-flex min-h-10 items-center gap-2 rounded-control border border-border bg-card px-3 text-sm font-medium transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={onToggleHistory} type="button"><Clock3 size={15}/>{showHistory ? "Hide pricing history" : "Pricing history"}</button>
    </header>
    <section aria-label="Recurring plan billing period" className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-semibold">Show prices for</span>
      <span className="inline-flex gap-1 rounded-control bg-muted p-1">
      {([ ["annual", "Yearly"], ["monthly", "Monthly"] ] as const).map(([value, label]) => <button aria-pressed={period === value} className={`min-h-8 rounded-[calc(var(--radius-control)-2px)] px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-10 ${period === value ? "bg-card text-foreground shadow-raised" : "text-muted-foreground hover:text-foreground"}`} key={value} onClick={() => setPeriod(value)} type="button">{label}</button>)}</span>
    </section>
    <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">{buildCommercialPlanCards(pricing).map(({ planKey, isActive, currentPrices, otherActivePrices }) => {
      const selected = recurringPriceForPeriod(currentPrices, period);
      return <article className="flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-card p-5 shadow-raised sm:p-6" key={planKey}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-lg font-bold tracking-[-0.01em]">{commercialPlanNames[planKey]}</h3><p className="mt-1 text-sm text-muted-foreground">ETB plan pricing</p></div><span className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${isActive ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}><BadgeCheck size={14}/>{isActive ? "Active" : "Inactive"}</span></div>
        <>
          <div className="mt-5 rounded-control border border-border bg-background p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><p className="text-sm font-semibold">{period === "annual" ? "Yearly" : "Monthly"} price</p><span className="text-xs text-muted-foreground">{period === "annual" ? "12 months" : "1 month"}</span></div>
            {selected ? <p className="mt-3 break-words text-2xl font-bold tracking-tight text-foreground">{amountText(selected.amount, selected.currency)}</p> : <p className="mt-3 text-lg font-semibold text-muted-foreground">Not configured</p>}
            <p className="mt-1 text-xs text-muted-foreground">{selected ? "Current configured price" : `No ${period === "annual" ? "yearly" : "monthly"} price is set.`}</p>
          </div>
          <div className="mt-3 rounded-control bg-surface-secondary p-4 text-sm text-foreground">
            <p className="font-semibold">Checkout availability</p>
            <p className="mt-1 leading-5 text-muted-foreground">{!isActive ? "Unavailable while this plan is inactive." : selected ? "Available for this billing period." : `Unavailable until a ${period === "annual" ? "yearly" : "monthly"} price is configured.`}</p>
          </div>
        </>
        {otherActivePrices.length > 0 && <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Other active legacy price records</summary><ul className="mt-2 space-y-1">{otherActivePrices.map(price => <li key={price.id}>{amountText(price.amount, price.currency)} · {periodText(price.billingPeriod)}</li>)}</ul></details>}
        <button className="mt-auto inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-control border border-border-strong bg-card px-3 text-sm font-semibold text-foreground shadow-raised transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => onEdit(planKey)} type="button"><Pencil size={15}/>Edit pricing</button>
      </article>;
    })}</div>
    {showHistory && <section aria-labelledby="pricing-history-heading" className="overflow-hidden rounded-card border border-border bg-card"><div className="border-b border-border px-5 py-4"><h3 className="font-semibold" id="pricing-history-heading">Pricing history</h3><p className="mt-1 text-sm text-muted-foreground">Previous and new prices recorded by each saved update.</p></div><div className="overflow-x-auto"><table className="portal-card-table w-full min-w-[740px] text-left text-sm"><thead className="bg-surface-secondary text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3">Plan</th><th>Billing period</th><th>Previous price</th><th>New price</th><th>Effective date</th><th>Reason</th></tr></thead><tbody className="divide-y divide-border">{history.map(row => <tr key={row.id}><td className="px-4 py-3 font-medium" data-card-title="">{commercialPlanNames[row.planKey as CommercialKey] ?? "Other plan"}</td><td data-label="Billing period">{periodText(row.period)}</td><td data-label="Previous price">{row.previous ?? "No prior price"}</td><td className="font-semibold" data-label="New price">{row.next}</td><td className="whitespace-nowrap" data-label="Effective date">{new Date(row.occurredAt).toLocaleString()}</td><td className="max-w-56 text-muted-foreground" data-label="Reason">{row.reason || "—"}</td></tr>)}</tbody></table>{history.length === 0 && <p className="p-5 text-sm text-muted-foreground">No pricing changes have been recorded.</p>}</div></section>}
  </div>;
}
