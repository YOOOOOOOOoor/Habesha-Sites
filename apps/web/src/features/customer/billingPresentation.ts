import type { z } from "zod";
import { ACCOUNT_CATEGORY_LABELS, type CustomerPaymentPricesSchema, type AccountCategoryKey, type CustomerAccountCategory, type CustomerSubscriptionSummary, type CustomerTemporaryLimit, type PaymentRequest, type PlanKey, type PublicPlanInformation, type WebsiteTypePrices } from "@habesha/contracts";

type PublicPrice = NonNullable<PublicPlanInformation["pricing"]>[number];
type CustomerPaymentPrice = z.infer<typeof CustomerPaymentPricesSchema>["prices"][number];
export type CatalogPeriod = "monthly" | "annual";

/** "Restaurant account", or what to say when the account has no type yet or is being reviewed. */
export function accountTypeBadge(account: CustomerAccountCategory | null | undefined): string | undefined {
  if (account === undefined) return undefined;
  if (account?.categoryKey) return `${ACCOUNT_CATEGORY_LABELS[account.categoryKey]} account`;
  if (account?.needsReview) return "Website type being reviewed";
  return "No website type yet";
}

/**
 * The account's own prices, shaped like catalog prices so existing plan components can show them.
 * `pricing` leaves out periods closed for checkout (`isClosed` says which); `all` keeps them, for renewal options.
 */
export function accountPricing(prices: CustomerPaymentPrice[]) {
  const open: PublicPrice[] = [];
  const all: PublicPrice[] = [];
  const closed = new Set<string>();
  for (const price of prices) {
    const promotion = price.promotion ? { id: price.promotion.id, name: price.promotion.name, planKey: price.planKey, billingPeriod: price.billingPeriod, status: "active" as const, percentage: price.promotion.percentage, baseAmount: price.amount, discountAmount: price.promotion.discountAmount, finalAmount: price.promotion.finalAmount, startsAt: price.promotion.startsAt, endsAt: price.promotion.endsAt } : null;
    const shown = { planKey: price.planKey, currency: price.currency, billingPeriod: price.billingPeriod, amount: price.amount, promotion };
    all.push(shown);
    if (price.checkoutAvailable === false) closed.add(`${price.planKey}:${price.billingPeriod}`);
    else open.push(shown);
  }
  return { pricing: open, all, isClosed: (planKey: PlanKey, period: CatalogPeriod) => closed.has(`${planKey}:${period}`) };
}

/** A website type's prices, shaped like catalog prices, for previewing before the type is chosen. Offers are not included. */
export function websiteTypePricing(type: WebsiteTypePrices): PublicPrice[] {
  return type.plans.flatMap((plan) => ([["monthly", plan.monthly], ["annual", plan.annual]] as const)
    .filter((entry): entry is readonly [CatalogPeriod, number] => entry[1] !== null)
    .map(([billingPeriod, amount]) => ({ planKey: plan.planKey, currency: "ETB", billingPeriod, amount })));
}

/** Whole-number percentage saved by paying yearly instead of 12 monthly payments; undefined when there is no saving. */
export function yearlySavingPercent(monthly: number | undefined, annual: number | undefined): number | undefined {
  if (!monthly || !annual) return undefined;
  const percent = Math.round((1 - annual / (monthly * 12)) * 100);
  return percent > 0 ? percent : undefined;
}

const listAmount = (price: PublicPrice | undefined) => price?.amount;
/** Saving for one plan, from base prices (offers are temporary, so they don't count). */
export function planYearlySaving(pricing: PublicPrice[], planKey: PlanKey) {
  const find = (period: CatalogPeriod) => pricing.find((price) => price.planKey === planKey && price.billingPeriod === period && price.currency === "ETB");
  return yearlySavingPercent(listAmount(find("monthly")), listAmount(find("annual")));
}
/** Largest saving across plans, for the "Yearly · save N%" switch. */
export function bestYearlySaving(pricing: PublicPrice[], planKeys: PlanKey[]) {
  const savings = planKeys.map((key) => planYearlySaving(pricing, key)).filter((value): value is number => value !== undefined);
  return savings.length ? Math.max(...savings) : undefined;
}

/** The type a payment was priced for. */
export function paymentWebsiteType(payment: PaymentRequest): AccountCategoryKey | undefined {
  return payment.accountCategoryKey ?? payment.pricingSnapshot?.websiteCategoryKey ?? payment.pricingSnapshot?.accountCategoryKey ?? undefined;
}

/** Admin review line: the website type a payment was priced for, and which price applied. */
export function paymentPriceBasis(payment: PaymentRequest): string {
  const type = paymentWebsiteType(payment);
  if (!type) return "Not recorded (default price)";
  const label = ACCOUNT_CATEGORY_LABELS[type];
  const source = payment.pricingSnapshot?.priceSource;
  if (source === "category") return `${label} · ${label} price`;
  if (source) return `${label} · default price`;
  return label;
}

/**
 * When the price the account pays now differs from what the next renewal will cost.
 * `paid` is the approved payment behind the current period; `next` is today's price for the same plan and period.
 */
export function renewalPriceChange(summary: CustomerSubscriptionSummary, paid: PaymentRequest | undefined, next: PublicPrice | undefined) {
  const subscription = summary.subscription;
  if (!paid || !next || !subscription?.expiresAt || subscription.cancellationScheduled || !["active", "grace"].includes(subscription.status)) return undefined;
  const nextAmount = next.promotion?.status === "active" ? next.promotion.finalAmount : next.amount;
  if (next.currency !== paid.currency || Math.abs(nextAmount - paid.amount) < 0.005) return undefined;
  return { paidAmount: paid.amount, nextAmount, currency: next.currency, renewsAt: subscription.expiresAt, offer: next.promotion?.status === "active" ? next.promotion.name : undefined };
}

const dateOnly = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
function valueText(value: CustomerTemporaryLimit["value"]) {
  return value === null ? "Unlimited" : value === true ? "Included" : value === false ? "Not included" : value.toLocaleString();
}
/** Plain-language line for a temporary change: "15 until Dec 20, 2026", "300 from Jan 5, 2027 to Feb 5, 2027". */
export function temporaryLimitText(limit: CustomerTemporaryLimit, format: (value: string) => string = dateOnly) {
  return limit.status === "active" ? `${valueText(limit.value)} until ${format(limit.endsAt)}` : `${valueText(limit.value)} from ${format(limit.startsAt)} to ${format(limit.endsAt)}`;
}
/** Short tag next to a temporary change: "Ends in 3 days", "Ends today", "Starts Jan 5". */
export function temporaryLimitTag(limit: CustomerTemporaryLimit, now = Date.now()) {
  if (limit.status === "scheduled") return `Starts ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(limit.startsAt))}`;
  const days = Math.ceil((Date.parse(limit.endsAt) - now) / 86_400_000);
  return days <= 0 ? "Ends today" : days === 1 ? "Ends tomorrow" : `Ends in ${days} days`;
}
