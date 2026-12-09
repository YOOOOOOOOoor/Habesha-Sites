import type { PlanKey, PlanPricingAdmin } from "@habesha/contracts";

export type CommercialPlanKey = Exclude<PlanKey, "legacy_free" | "test_plan">;
export type RecurringBillingPeriod = "monthly" | "annual";
export const commercialPlanKeys: CommercialPlanKey[] = ["free", "basic", "premium"];
export const commercialPlanNames: Record<CommercialPlanKey, string> = {
  free: "Essential",
  basic: "Professional",
  premium: "Business Plus",
};

export function recurringPriceForPeriod(prices: PlanPricingAdmin["prices"], period: RecurringBillingPeriod) {
  return prices.find(price => price.billingPeriod === period);
}

export function buildCommercialPlanCards(pricing: PlanPricingAdmin) {
  return commercialPlanKeys.flatMap((planKey) => {
    const plan = pricing.plans.find((item) => item.planKey === planKey);
    if (!plan) return [];
    const activePrices = pricing.prices.filter((price) => price.planKey === planKey && price.isActive);
    const currentPrices = activePrices.filter((price) => price.currency === "ETB" && (price.billingPeriod === "monthly" || price.billingPeriod === "annual") && price.amount > 0);
    const otherActivePrices = activePrices.filter((price) => !currentPrices.includes(price));
    return [{ ...plan, planKey, commercialName: commercialPlanNames[planKey], billingPeriod: "monthly/yearly", currentPrices, otherActivePrices }];
  });
}
