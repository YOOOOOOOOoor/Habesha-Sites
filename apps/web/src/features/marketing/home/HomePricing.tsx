import { useRef, useState } from "react";
import { Link } from "react-router";
import { Check, Minus } from "lucide-react";
import { ACCOUNT_CATEGORY_LABELS, AccountCategoryKeySchema, type AccountCategoryKey, type PlanEntitlementFeatureKey, type PublicPlanInformation, type ResolvedHomepageContent, type WebsiteTypePrices } from "@habesha/contracts";
import { bestYearlySaving, planYearlySaving } from "@/features/customer/billingPresentation";
import type { MarketingAccountStatus } from "./MarketingSiteHeader";
import { Accented, Icon } from "./homeUi";

type Period = "monthly" | "annual";
const LIMIT_NAMES: Record<PlanEntitlementFeatureKey, { singular: string; plural: string }> = {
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

const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount); }
  catch { return `${currency} ${amount}`; }
};
const isAnnual = (period: string) => period === "annual" || period === "year" || period === "yearly";
const isMonthly = (period: string) => period === "monthly" || period === "month";

export type PlanPrice = { amount: string; per?: string; note?: string };
/** Configured prices for a plan and billing period. Manual prices show for both periods. Nothing is invented. */
export function planPrices(information: PublicPlanInformation, planKey: string, period: Period): PlanPrice[] {
  return (information.pricing ?? []).filter((price) => price.planKey === planKey && (price.billingPeriod === "manual" || (period === "monthly" ? isMonthly(price.billingPeriod) : isAnnual(price.billingPeriod)))).map((price) => {
    if (price.billingPeriod === "manual") return { amount: money(price.amount, price.currency), note: "manual activation" };
    const per = isAnnual(price.billingPeriod) ? "/ year" : "/ month";
    if (price.promotion) return { amount: money(price.promotion.finalAmount, price.currency), per, note: `${money(price.amount, price.currency)} − ${price.promotion.percentage}% (${price.promotion.name})` };
    return { amount: money(price.amount, price.currency), per };
  });
}
type CatalogPrice = NonNullable<PublicPlanInformation["pricing"]>[number];
const round2 = (value: number) => Math.round(value * 100) / 100;
/**
 * Catalog prices for one website type. Where the type has its own price, an active offer keeps its percentage;
 * the final price is confirmed by the server at checkout. Plans or periods the type doesn't offer are left out.
 */
export function typeCatalogPricing(pricing: CatalogPrice[], type: WebsiteTypePrices): CatalogPrice[] {
  return type.plans.flatMap((plan) => (["monthly", "annual"] as const).flatMap((period) => {
    const amount = plan[period];
    if (amount === null) return [];
    const base = pricing.find((price) => price.planKey === plan.planKey && price.billingPeriod === period && price.currency === "ETB");
    if (base && Math.abs(base.amount - amount) < 0.005) return [base];
    const promotion = base?.promotion ? { ...base.promotion, baseAmount: amount, discountAmount: round2(amount * base.promotion.percentage / 100), finalAmount: round2(amount - amount * base.promotion.percentage / 100) } : null;
    return [{ planKey: plan.planKey, currency: "ETB", billingPeriod: period, amount, promotion, ...(base?.upcomingPromotions ? { upcomingPromotions: base.upcomingPromotions } : {}) }];
  }));
}

/** One line per entitlement: "1 website", "Unlimited menu items", "Customer reviews". */
export function featureLine(label: string, key: PlanEntitlementFeatureKey, value: boolean | number | null): { text: string; included: boolean } {
  if (typeof value === "boolean") return { text: label, included: value };
  if (value === null) return { text: `Unlimited ${LIMIT_NAMES[key].plural}`, included: true };
  return { text: `${value} ${value === 1 ? LIMIT_NAMES[key].singular : LIMIT_NAMES[key].plural}`, included: value > 0 };
}

/**
 * Pricing from the live plan configuration. Copy comes from homepage content; plans, features and prices
 * come only from the plans API. The last plan is highlighted, as in the design.
 */
export function HomePricing({ content, information, loading, error, onRetry, accountStatus, websiteTypes }: {
  content: ResolvedHomepageContent["pricing"];
  information?: PublicPlanInformation;
  /** Prices by website type. Without them, the default prices show and no type picker appears. */
  websiteTypes?: WebsiteTypePrices[];
  loading: boolean;
  error?: string;
  onRetry: () => void;
  accountStatus: MarketingAccountStatus;
}) {
  const [period, setPeriod] = useState<Period>("monthly");
  const [websiteType, setWebsiteType] = useState<AccountCategoryKey>("restaurant");
  const dialog = useRef<HTMLDialogElement>(null);
  const [detailKey, setDetailKey] = useState("");
  const plans = information?.plans ?? [];
  const selectedType = websiteTypes?.find((type) => type.categoryKey === websiteType);
  const shown: PublicPlanInformation | undefined = information && selectedType ? { ...information, pricing: typeCatalogPricing(information.pricing ?? [], selectedType) } : information;
  const hasPrices = Boolean(shown?.pricing?.length);
  const yearlySaving = bestYearlySaving(shown?.pricing ?? [], plans.map((plan) => plan.planKey));
  const typeLabel = selectedType ? ACCOUNT_CATEGORY_LABELS[selectedType.categoryKey] : undefined;
  const detailPlan = plans.find(plan => plan.planKey === detailKey);
  const labels = new Map(information?.features.map(feature => [feature.key, feature.label]));
  function features(plan: typeof plans[number]) {
    return plan.features.flatMap(entry => {
      const label = labels.get(entry.key);
      return label ? [{ ...featureLine(label, entry.key, entry.value), key: entry.key,
        differs: plans.some(other => other.features.find(feature => feature.key === entry.key)?.value !== entry.value) }] : [];
    });
  }
  return <section aria-labelledby="price-title" className="lp-wrap lp-sec lp-pricing" id="pricing" tabIndex={-1}>
    <div>
      <div className="lp-head">
        <h2 id="price-title"><Accented accent={content.headingAccent} text={content.heading} /></h2>
        <p className="lp-lead">{content.description}</p>
        {websiteTypes && websiteTypes.length > 0 && plans.length > 0 && <div className="lp-types">
          <p className="lp-types-label" id="price-type-label">What are you building?</p>
          <div aria-labelledby="price-type-label" className="lp-type-options" role="radiogroup">{AccountCategoryKeySchema.options.map((key) => <button aria-checked={websiteType === key} key={key} onClick={() => setWebsiteType(key)} role="radio" type="button">{ACCOUNT_CATEGORY_LABELS[key]}</button>)}</div>
        </div>}
        {hasPrices && plans.length > 0 && <div aria-label="Billing period" className="lp-period" role="group">
          <button aria-pressed={period === "monthly"} onClick={() => setPeriod("monthly")} type="button">Monthly</button>
          <button aria-pressed={period === "annual"} onClick={() => setPeriod("annual")} type="button">Annual{yearlySaving && <span className="lp-save"> save {yearlySaving}%</span>}</button>
        </div>}
        {typeLabel && plans.length > 0 && <div className="lp-type-note"><p>Showing <b>{typeLabel}</b> plans. Pricing varies by category.</p></div>}
      </div>
      {loading && <p className="lp-price-state" role="status">Loading current plan features…</p>}
      {!loading && error && <div className="lp-price-state" role="alert"><p>{error}</p><button className="lp-btn lp-btn-outline" onClick={onRetry} type="button">Try again</button></div>}
      {!loading && !error && information && plans.length === 0 && <p className="lp-price-state" role="status">Plans are temporarily unavailable. Please check again soon.</p>}
      {plans.length > 0 && <div className="lp-plans">
        {plans.map((plan, index) => {
          const highlighted = index === plans.length - 1 && plans.length > 1;
          const prices = planPrices(shown!, plan.planKey, period);
          const saving = planYearlySaving(shown?.pricing ?? [], plan.planKey);
          const lines = features(plan);
          const highlights = lines.filter(line => line.included).sort((a, b) => Number(b.differs) - Number(a.differs)).slice(0, 3);
          return <article className={`lp-plan${highlighted ? " lp-full" : ""}`} key={plan.planKey}>
            <div><h3 className="lp-pname">{plan.displayName}</h3>{!plan.isActive && <div className="lp-pdesc">Not currently available</div>}</div>
            {prices.length > 0
              ? <div className="lp-price-list">{prices.map((price) => <div key={`${price.amount}${price.note ?? ""}`}><div className="lp-price">{price.amount}{price.per && <> <small>{price.per}</small></>}</div>{price.note && <div className="lp-price-note-line">{price.note}</div>}</div>)}{saving && <div className="lp-price-note-line">{period === "annual" ? `Save ${saving}% compared with monthly` : `Save ${saving}% with yearly billing`}</div>}</div>
              : <div className="lp-price lp-price-pending">{hasPrices ? `No ${period === "annual" ? "annual" : "monthly"} price` : "Pricing details coming soon"}</div>}
            {!plan.isActive
              ? <p className="lp-plan-status" role="status">This plan is not currently available for requests.</p>
              : accountStatus === "authenticated"
                ? <p className="lp-plan-status" role="status">You are signed in. Use Dashboard to manage your website.</p>
                : accountStatus === "loading"
                  ? <span aria-hidden="true" className="lp-btn lp-btn-placeholder" />
                  : <><Link className={`lp-btn ${highlighted ? "lp-btn-ink" : "lp-btn-outline"}`} state={selectedType ? { websiteType: selectedType.categoryKey } : undefined} to="/register">Get started</Link>{typeLabel && <p className="lp-plan-next">Next: create your account and confirm {typeLabel} as your website type.</p>}</>}
            <ul>{lines.map(line => <li key={line.key} data-summary={highlights.includes(line) || undefined} className={line.included ? undefined : "lp-excluded"}><Icon icon={line.included ? Check : Minus} /><span>{line.text}{!line.included && <span className="lp-sr-only"> (not included)</span>}</span></li>)}</ul>
            <button className="lp-plan-more" aria-label={`See more about ${plan.displayName}`} onClick={() => { setDetailKey(plan.planKey); dialog.current?.showModal(); }} type="button">See more</button>
          </article>;
        })}
      </div>}
      <dialog className="lp-plan-detail" ref={dialog} aria-labelledby="lp-detail-title">
        <h3 id="lp-detail-title">{detailPlan?.displayName}</h3>
        {detailPlan && <ul>{features(detailPlan).map(line => <li key={line.key}>{line.text}{!line.included && " (not included)"}</li>)}</ul>}
        <form method="dialog"><button className="lp-btn lp-btn-outline">Close</button></form>
      </dialog>
      <p className="lp-price-note">{content.explanatoryText}{plans.some((plan) => plan.isActive) && accountStatus === "unauthenticated" ? " New accounts start on the default plan; Get started does not choose or pay for a plan." : ""}</p>
    </div>
  </section>;
}
