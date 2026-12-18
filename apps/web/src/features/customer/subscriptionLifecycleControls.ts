import type { CustomerSubscriptionSummary, PlanKey, PublicPlanInformation } from "@habesha/contracts";

type Subscription = CustomerSubscriptionSummary["subscription"];
type LifecycleAction = "cancel" | "reactivate";
type DowngradeAction = "schedule" | "cancel";
export type RenewalBillingPeriod = "monthly" | "yearly";
const planRank: Record<PlanKey, number> = { legacy_free: -1, free: 0, basic: 1, premium: 2, test_plan: -1 };

export function canCancelSubscription(summary: CustomerSubscriptionSummary) {
  const subscription = summary.subscription;
  return (summary.currentPlan.planKey === "basic" || summary.currentPlan.planKey === "premium")
    && subscription?.status === "active"
    && subscription.expiresAt !== null
    && !subscription.cancellationScheduled;
}

export function canReactivateSubscription(summary: CustomerSubscriptionSummary) {
  const subscription = summary.subscription;
  return (summary.currentPlan.planKey === "basic" || summary.currentPlan.planKey === "premium")
    && subscription?.status === "active"
    && subscription.expiresAt !== null
    && subscription.cancellationScheduled === true;
}

export function hasPendingScheduledDowngrade(summary: CustomerSubscriptionSummary) {
  const subscription = summary.subscription;
  return Boolean(subscription?.scheduledDowngradePlanKey)
    && (subscription?.scheduledDowngradeAppliedAt === null || subscription?.scheduledDowngradeAppliedAt === undefined);
}

export function eligibleDowngradePlanKeys(information: PublicPlanInformation, currentPlanKey: PlanKey): Array<"free" | "basic"> {
  return information.plans
    .filter((plan) => (plan.planKey === "free" || plan.planKey === "basic")
      && plan.isActive
      && planRank[plan.planKey] < planRank[currentPlanKey]
      && (plan.planKey === "free" || Boolean(information.pricing?.some((price) => price.planKey === plan.planKey && price.currency === "ETB" && price.amount > 0 && (price.billingPeriod === "monthly" || price.billingPeriod === "annual")))))
    .map((plan) => plan.planKey as "free" | "basic");
}

export function canScheduleDowngrade(summary: CustomerSubscriptionSummary, choices: readonly ("free" | "basic")[]) {
  return (summary.currentPlan.planKey === "basic" || summary.currentPlan.planKey === "premium")
    && summary.subscription?.status === "active"
    && summary.subscription.expiresAt !== null
    && !hasPendingScheduledDowngrade(summary)
    && choices.length > 0;
}

export function canCancelScheduledDowngrade(summary: CustomerSubscriptionSummary) {
  return summary.subscription?.status === "active"
    && hasPendingScheduledDowngrade(summary)
    && Boolean(summary.subscription.scheduledDowngradeAt);
}

function catalogPeriod(period: RenewalBillingPeriod) { return period === "yearly" ? "annual" : "monthly"; }

export function availableRenewalBillingPeriods(summary: CustomerSubscriptionSummary, information: PublicPlanInformation): RenewalBillingPeriod[] {
  const subscription = summary.subscription;
  if (!subscription || subscription.status !== "active" || !subscription.expiresAt || summary.currentPlan.planKey === "premium") return [];
  const available = new Set((information.pricing ?? [])
    .filter((price) => price.planKey === summary.currentPlan.planKey && price.currency === "ETB")
    .map((price) => price.billingPeriod));
  return (["monthly", "yearly"] as const).filter((period) => available.has(catalogPeriod(period)));
}

export function renewalBillingPrice(information: PublicPlanInformation, planKey: PlanKey, period: RenewalBillingPeriod) {
  return (information.pricing ?? []).find((price) => price.planKey === planKey && price.currency === "ETB" && price.billingPeriod === catalogPeriod(period));
}

export function selectedRenewalBillingPeriod(summary: CustomerSubscriptionSummary): RenewalBillingPeriod | undefined {
  const preference = summary.subscription?.renewalBillingPeriod;
  return preference === "monthly" || preference === "yearly" ? preference : undefined;
}

export async function runRenewalBillingPeriodAction(
  period: RenewalBillingPeriod,
  currentPeriod: RenewalBillingPeriod | undefined,
  operations: { update(period: RenewalBillingPeriod): Promise<void>; refresh(): Promise<void> },
) {
  if (period === currentPeriod) return false;
  await operations.update(period);
  await operations.refresh();
  return true;
}

type LifecycleOperations = { cancel?(): Promise<void>; reactivate?(): Promise<void>; refresh(): Promise<void> };

/** Each action requires only its own operation (customers can reactivate without a cancel operation). */
export async function runSubscriptionLifecycleAction(action: "cancel", operations: LifecycleOperations & { cancel(): Promise<void> }): Promise<void>;
export async function runSubscriptionLifecycleAction(action: "reactivate", operations: LifecycleOperations & { reactivate(): Promise<void> }): Promise<void>;
export async function runSubscriptionLifecycleAction(action: LifecycleAction, operations: LifecycleOperations): Promise<void> {
  if (action === "cancel") await operations.cancel!();
  else await operations.reactivate!();
  await operations.refresh();
}

export async function runScheduledDowngradeAction(
  action: DowngradeAction,
  operations: { schedule(planKey: "free" | "basic"): Promise<void>; cancel(): Promise<void>; refresh(): Promise<void> },
  planKey?: "free" | "basic",
) {
  if (action === "schedule") {
    if (!planKey) throw new Error("Choose an available lower plan before confirming the downgrade.");
    await operations.schedule(planKey);
  } else {
    await operations.cancel();
  }
  await operations.refresh();
}

export async function runSingleFlightAction(lock: { current: boolean }, action: () => Promise<void>) {
  if (lock.current) return false;
  lock.current = true;
  try {
    await action();
    return true;
  } finally {
    lock.current = false;
  }
}

export type { LifecycleAction, Subscription };
