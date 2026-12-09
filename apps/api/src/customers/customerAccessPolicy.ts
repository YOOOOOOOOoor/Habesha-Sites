type LifecycleWriteState = {
  subscriptionState: string;
  trialState: string;
  accountActive?: boolean;
};

/** A write requires current paid subscription coverage or a live trial; grace is read-only. */
export function customerCanWriteWebsite(state: LifecycleWriteState, _path: string): boolean {
  if (state.accountActive === false) return false;
  if (state.subscriptionState === "grace") return false;
  if (state.subscriptionState === "manually_deactivated") return false;
  if (state.subscriptionState === "active") return true;
  if (state.trialState === "active") return true;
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
