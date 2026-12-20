type LifecycleWriteState = {
  subscriptionState: string;
  trialState: string;
  accountActive?: boolean;
  acquisitionType?: string | null;
};

/** The parts of a website a customer can shape before paying: content, photos, products and settings. */
export function isUnpaidDraftWritePath(path: string): boolean {
  return path === "content" || path === "settings" || path === "media" || path.startsWith("media/")
    || path === "products" || path.startsWith("products/") || path === "product-categories" || path.startsWith("product-categories/");
}

/**
 * A self-registered customer whose first subscription has not started yet. They build their draft for free;
 * paying is what publishes it. Administrator-created accounts and lapsed paid accounts are not drafts.
 */
export function customerIsUnpaidSelfServiceDraft(state: LifecycleWriteState): boolean {
  return state.accountActive !== false && state.acquisitionType === "self_service"
    && state.subscriptionState === "awaiting_payment" && state.trialState !== "active";
}

/**
 * A write requires current paid subscription coverage or a live trial; grace is read-only.
 * Exception: an unpaid self-service draft may edit (never publish) so new customers can start at once.
 */
export function customerCanWriteWebsite(state: LifecycleWriteState, path: string): boolean {
  if (state.accountActive === false) return false;
  if (state.subscriptionState === "grace") return false;
  if (state.subscriptionState === "manually_deactivated") return false;
  if (state.subscriptionState === "active") return true;
  if (state.trialState === "active") return true;
  if (customerIsUnpaidSelfServiceDraft(state) && isUnpaidDraftWritePath(path)) return true;
  return false;
}

export function customerCanCreateWebsite(state: Pick<LifecycleWriteState, "subscriptionState">): boolean {
  return state.subscriptionState !== "grace";
}

/** Temporary write restrictions apply to ordinary trials, not canonical paid grants. */
export function customerHasRestrictedTrialWrites(state: {
  trialState: string;
  subscriptionPlanKey: string | null;
  subscriptionState: string;
  currentPeriodIsAdminBusinessPlusGrant: boolean;
}): boolean {
  if (state.trialState !== "active") return false;
  if (state.subscriptionPlanKey === "test_plan" && state.subscriptionState === "active") return false;
  if (state.subscriptionPlanKey === "premium" && state.subscriptionState === "active" && state.currentPeriodIsAdminBusinessPlusGrant) return false;
  return true;
}
