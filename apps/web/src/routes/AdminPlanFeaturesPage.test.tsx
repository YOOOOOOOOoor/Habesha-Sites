import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CustomerEntitlementOverrideSchema, EntitlementOverrideSchema, PLAN_ENTITLEMENT_FEATURES, PlanEntitlementAdminResponseSchema } from "@habesha/contracts";
import { entitlementOverrideScopeLabel, mergePlanEntitlementDrafts, PlanEntitlementComparison } from "./AdminPlanFeaturesPage.js";

test("reloading plans initializes missing drafts without erasing another plan's unsaved edits", () => {
  const plan = (planKey: "free" | "basic" | "premium", displayName: string, websiteLimit: number | null) => ({
    planKey, displayName, isActive: true,
    features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: key === "website_limit" ? websiteLimit : valueType === "boolean" ? false : null })),
  });
  const plans = [plan("free", "Essential", 1), plan("basic", "Professional", 1), plan("premium", "Business Plus", null)];
  const current = { free: { custom_pages:false, advanced_design:false, remove_branding:false, visitor_analytics:false, customer_reviews:true, priority_support:false, website_limit:2, menu_item_limit:30, menu_category_limit:5, gallery_image_limit:10, team_member_limit:2 } } as const;
  const merged = mergePlanEntitlementDrafts(current, plans);
  assert.equal(merged.free?.website_limit, 2);
  assert.equal(merged.basic?.website_limit, 1);
  assert.equal(merged.premium?.website_limit, null);
});

test("plan configuration comparison names all tiers and clearly displays the saved matrix and unlimited limits", () => {
  const matrix = {
    free: { custom_pages:false, advanced_design:false, remove_branding:false, visitor_analytics:false, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:30, menu_category_limit:5, gallery_image_limit:10, team_member_limit:2 },
    basic: { custom_pages:true, advanced_design:true, remove_branding:false, visitor_analytics:true, customer_reviews:true, priority_support:false, website_limit:1, menu_item_limit:100, menu_category_limit:15, gallery_image_limit:30, team_member_limit:5 },
    premium: { custom_pages:true, advanced_design:true, remove_branding:true, visitor_analytics:true, customer_reviews:true, priority_support:true, website_limit:null, menu_item_limit:null, menu_category_limit:null, gallery_image_limit:null, team_member_limit:null },
  } as const;
  const data = PlanEntitlementAdminResponseSchema.parse({
    features: PLAN_ENTITLEMENT_FEATURES,
    plans: Object.entries(matrix).map(([planKey, values]) => ({ planKey, displayName: planKey, isActive: true, features: Object.entries(values).map(([key, value]) => ({ key, value })) })),
  });
  const html = renderToStaticMarkup(createElement(PlanEntitlementComparison, { features: data.features, plans: data.plans }));
  for (const name of ["Essential", "Professional", "Business Plus"]) assert.ok(html.includes(name));
  for (const value of ["1 website", "30 menu items", "100 menu items", "15 menu categories", "30 gallery images", "5 team members"]) assert.ok(html.includes(value), value);
  assert.ok((html.match(/Unlimited/gu) ?? []).length >= 5);
  assert.match(html, /Customer reviews/u);
  for (const group of ["Website experience", "Insights and engagement", "Support", "Usage allowances"]) assert.ok(html.includes(group));
  assert.doesNotMatch(html, /free|basic|premium|custom_pages|website_limit|menu_item_limit/u);
  assert.match(html, /Unlimited means no configured maximum/u);
});

test("override management labels plan-wide and customer-specific scopes distinctly", () => {
  const plans=[{planKey:"basic" as const,displayName:"Professional",isActive:true,features:[]}];
  const base={id:"10000000-0000-4000-8000-000000000010",featureKey:"custom_pages" as const,value:true,startsAt:"2026-11-26T00:00:00.000Z",expiresAt:"2026-12-26T00:00:00.000Z",createdByUserId:"10000000-0000-4000-8000-000000000011",createdAt:"2026-11-26T00:00:00.000Z",updatedByUserId:null,updatedAt:"2026-11-26T00:00:00.000Z",reason:"Approved exception",cancelledAt:null,cancelledByUserId:null,cancellationReason:null,status:"active" as const};
  const planOverride=EntitlementOverrideSchema.parse({...base,planKey:"basic"});
  const customerOverride=CustomerEntitlementOverrideSchema.parse({...base,customerUserId:"10000000-0000-4000-8000-000000000012",customerDisplayName:"Customer A"});
  assert.equal(entitlementOverrideScopeLabel(planOverride,plans),"Plan · Professional");
  assert.equal(entitlementOverrideScopeLabel(customerOverride,plans),"Customer · Customer A");
});
