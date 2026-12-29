import { useState } from "react";
import { History } from "lucide-react";
import type { PlanPricingAdmin, PlanKey } from "@habesha/contracts";
import { buttonClassName } from "@/components/ui/button";
import { commercialPlanNames, type CommercialPlanKey } from "./adminPricingModel.js";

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

/** Every saved change to the plans' default prices. */
export function AdminDefaultPriceHistory({ pricing }: { pricing: PlanPricingAdmin }) {
  const [open, setOpen] = useState(false);
  const history = priceHistory(pricing);
  return <section aria-labelledby="default-price-history" className="min-w-0 overflow-hidden rounded-card border border-border bg-card shadow-raised">
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-6"><h3 className="text-[15px] font-semibold" id="default-price-history">Default price changes</h3><button aria-expanded={open} className={buttonClassName({ variant: "ghost", size: "sm" })} onClick={() => setOpen((value) => !value)} type="button"><History aria-hidden="true" size={14}/>{open ? "Hide" : `Show ${history.length}`}</button></div>
    {open && (history.length ? <ol className="divide-y divide-border border-t border-border">{history.map((row) => <li className="grid gap-0.5 px-5 py-3 text-sm sm:px-6" key={row.id}><span><span className="font-medium">{commercialPlanNames[row.planKey as CommercialPlanKey] ?? "Other plan"} · {periodText(row.period)}</span>: {row.previous ?? "No price"} → <strong>{row.next}</strong></span><span className="text-xs text-muted-foreground">{row.reason || "No reason given"} · {new Date(row.occurredAt).toLocaleString()}</span></li>)}</ol> : <p className="border-t border-border px-5 py-3 text-sm text-muted-foreground sm:px-6">No default prices have been changed yet.</p>)}
  </section>;
}
