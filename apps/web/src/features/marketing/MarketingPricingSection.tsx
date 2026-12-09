import { useState } from "react";
import { ArrowRight, Check, CircleMinus } from "lucide-react";
import type { PlanEntitlementFeatureKey, PublicPlanInformation } from "@habesha/contracts";
import type { CustomerAuthStatus } from "@/app/providers/CustomerAuthContext";

const limitNames: Record<PlanEntitlementFeatureKey, { singular: string; plural: string }> = {
  custom_pages: { singular: "custom page", plural: "custom pages" },
  advanced_design: { singular: "design option", plural: "design options" },
  remove_branding: { singular: "branding option", plural: "branding options" },
  visitor_analytics: { singular: "analytics feature", plural: "analytics features" },
  customer_reviews: { singular: "review feature", plural: "review features" },
  priority_support: { singular: "support option", plural: "support options" },
  website_limit: { singular: "website", plural: "websites" },
  menu_item_limit: { singular: "menu item", plural: "menu items" },
  menu_category_limit: { singular: "menu category", plural: "menu categories" },
  gallery_image_limit: { singular: "gallery image", plural: "gallery images" },
  team_member_limit: { singular: "team member", plural: "team members" },
};
function valueText(value: boolean | number | null, key: PlanEntitlementFeatureKey) {
  if (value === null) return "Unlimited";
  if (typeof value === "boolean") return value ? "Included" : "Not included";
  const label = limitNames[key];
  return `${value} ${value === 1 ? label.singular : label.plural}`;
}
function planPriceText(information: PublicPlanInformation, planKey: string, billingPeriod: "monthly" | "annual"): string[] {
  return (information.pricing ?? []).filter((price) => {
    if (price.planKey !== planKey) return false;
    if (price.billingPeriod === "manual") return true;
    if (billingPeriod === "monthly") return price.billingPeriod === "monthly" || price.billingPeriod === "month";
    return price.billingPeriod === "annual" || price.billingPeriod === "year" || price.billingPeriod === "yearly";
  }).map((price) => {
    let amount: string;
    try { amount = new Intl.NumberFormat(undefined, { style: "currency", currency: price.currency }).format(price.amount); }
    catch { amount = `${price.currency} ${price.amount}`; }
    if (price.billingPeriod === "manual") return `${amount} · manual activation`;
    const period = price.billingPeriod === "annual" || price.billingPeriod === "yearly" || price.billingPeriod === "year" ? "year" : "month";
    if (price.promotion) return `${amount} − ${price.promotion.percentage}% (${price.promotion.name}) = ${new Intl.NumberFormat(undefined,{style:"currency",currency:price.currency}).format(price.promotion.finalAmount)} / ${period}`;
    return `${amount} / ${period}`;
  });
}

export function MarketingPricingSection({ information, loading, error, onRetry, customerStatus = "unauthenticated", content }: { information?: PublicPlanInformation; loading: boolean; error?: string; onRetry: () => void; customerStatus?: CustomerAuthStatus; content?: {heading:string;description:string;explanatoryText:string} }) {
  const copy=content??{heading:"Choose a plan for your business",description:"Plans that fit your next step",explanatoryText:"Plan features, active prices and billing periods are shown from the current platform configuration."};
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "annual">("annual");
  return <section className="border-y border-border bg-secondary" id="pricing" tabIndex={-1} aria-labelledby="pricing-heading">
    <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-24 lg:px-12">
      <div className="mx-auto max-w-2xl text-center"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{copy.description}</p><h2 id="pricing-heading" className="mt-4 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">{copy.heading}</h2><p className="mt-4 text-sm leading-6 text-muted-foreground">{copy.explanatoryText}</p>{information && !information.pricing?.length && <p className="mt-3 inline-flex rounded-full bg-muted px-4 py-2 text-sm font-semibold text-secondary-foreground">Pricing details coming soon</p>}</div>
      {loading && <p className="mt-10 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground" role="status">Loading current plan features…</p>}
      {error && <div className="mt-10 rounded-xl border border-rose-200 bg-rose-50 p-5 text-center text-sm text-rose-900" role="alert"><p>{error}</p><button className="mt-3 rounded-lg border border-rose-300 px-4 py-2 font-medium" onClick={onRetry} type="button">Try again</button></div>}
      {information && information.plans.length === 0 && <p className="mt-10 rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground" role="status">Plans are temporarily unavailable. Please check again soon.</p>}
      {information && information.plans.length > 0 && <>
        <div aria-label="Billing period" className="mt-8 flex justify-center" role="group">
          <div className="inline-flex w-full max-w-xs rounded-full border border-border bg-card p-1 sm:w-auto">
            {([ ["monthly", "Monthly"], ["annual", "Yearly"] ] as const).map(([period, label]) => <button aria-pressed={billingPeriod === period} className={`min-h-10 flex-1 rounded-full px-5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex-none ${billingPeriod === period ? "bg-primary text-primary-foreground shadow-sm" : "text-secondary-foreground hover:bg-muted"}`} key={period} onClick={() => setBillingPeriod(period)} type="button">{label}</button>)}
          </div>
        </div>
        <div className="pricing-plan-scroller mt-5 grid items-start gap-4 lg:grid-cols-3">{information.plans.map((plan) => {
        const prices = planPriceText(information, plan.planKey, billingPeriod);
        return <article className={`rounded-2xl border bg-card p-5 sm:p-6 ${plan.planKey === "free" ? "border-primary/40 shadow-sm" : "border-border"}`} key={plan.planKey}>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{plan.isActive ? "Available plan" : "Unavailable plan"}</p><h3 className="mt-2 text-2xl font-semibold">{plan.displayName}</h3>{prices.length ? <div className="mt-2 space-y-1 text-sm font-semibold text-secondary-foreground">{prices.map((price) => <p key={price}>{price}</p>)}</div> : <><p className="mt-2 text-sm font-semibold text-secondary-foreground">{plan.isActive ? `${billingPeriod === "annual" ? "Yearly" : "Monthly"} price is not available for purchase` : "Plan not currently available"}</p><p className="mt-1 text-xs text-muted-foreground">{plan.isActive ? `No active ${billingPeriod === "annual" ? "yearly" : "monthly"} price is configured.` : "This plan is not currently accepting requests."}</p></>}
        <ul className="mt-5 space-y-3 border-t border-border pt-5">{plan.features.map((entry) => {
          const definition = information.features.find((feature) => feature.key === entry.key)!;
          const enabled = typeof entry.value === "boolean" && entry.value;
          return <li className="flex items-start gap-2.5 text-sm" key={entry.key}><span className={`mt-0.5 ${enabled || typeof entry.value !== "boolean" ? "text-primary" : "text-muted-foreground"}`}>{enabled || typeof entry.value !== "boolean" ? <Check aria-hidden="true" size={16} /> : <CircleMinus aria-hidden="true" size={16} />}</span><span className="min-w-0 flex-1"><span className="font-medium">{definition.label}</span><span className="ml-2 text-muted-foreground">{valueText(entry.value, entry.key)}</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{definition.description}</span></span></li>;
        })}</ul>
        {!plan.isActive ? <p className="mt-6 rounded-lg bg-muted p-3 text-center text-xs leading-5 text-secondary-foreground" role="status">This plan is not currently available for requests.</p> : customerStatus === "unauthenticated" ? <><a className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" href="/customer/register">Get started <ArrowRight aria-hidden="true" size={15} /></a><p className="mt-2 text-center text-xs leading-5 text-muted-foreground">Your account receives its default plan. This button does not select or assign a paid plan.</p></> : <p className="mt-6 rounded-lg bg-muted p-3 text-center text-xs leading-5 text-secondary-foreground" role="status">{customerStatus === "authenticated" ? "You are signed in. Use Dashboard in the navigation to manage your website." : "Sign-in links are shown after your session is checked."}</p>}
      </article>})}</div>
      </>}
    </div>
  </section>;
}
