import type { PlanEntitlementFeatureKey } from "@habesha/contracts";

type Feature = { key: PlanEntitlementFeatureKey; label: string };

export const PLAN_FEATURE_GROUPS = [
  { title: "Website experience", description: "Tools for shaping the public website.", keys: ["custom_pages", "advanced_design", "remove_branding"] },
  { title: "Insights and engagement", description: "Customer interaction and website insights.", keys: ["visitor_analytics", "customer_reviews"] },
  { title: "Support", description: "Service level included with the plan.", keys: ["priority_support"] },
  { title: "Usage allowances", description: "Maximum resources available to a customer.", keys: ["website_limit", "menu_item_limit", "menu_category_limit", "gallery_image_limit", "team_member_limit"] },
] as const satisfies readonly { title: string; description: string; keys: readonly PlanEntitlementFeatureKey[] }[];

const allowanceNames: Partial<Record<PlanEntitlementFeatureKey, string>> = { website_limit: "Website allowance", menu_item_limit: "Menu items", menu_category_limit: "Menu categories", gallery_image_limit: "Gallery images", team_member_limit: "Team members" };
export const planFeatureName = (feature: Feature) => allowanceNames[feature.key] ?? feature.label;

/** The comparison's rows, by group. Its pop-up editor uses the same ones, so both always match. */
export function groupPlanFeatures<T extends Feature>(features: readonly T[]) {
  return PLAN_FEATURE_GROUPS.flatMap((group) => {
    const entries = group.keys.map((key) => features.find((feature) => feature.key === key)).filter((feature): feature is T => Boolean(feature));
    return entries.length ? [{ ...group, features: entries }] : [];
  });
}
