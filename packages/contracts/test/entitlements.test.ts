import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PLAN_ENTITLEMENT_FEATURES,
  CustomerEntitlementOverrideCreateSchema,
  CustomerEntitlementOverrideUpdateSchema,
  CustomerEntitlementOverrideCancelSchema,
  CustomerEntitlementAuditEventSchema,
  EntitlementOverrideCreateSchema,
  EntitlementOverrideUpdateSchema,
  EntitlementOverrideCancelSchema,
  EntitlementAuditEventSchema,
  PlanEntitlementBatchUpdateSchema,
  PlanEntitlementValueRecordSchema,
  PublicPlanInformationSchema,
  isRegisteredEntitlementValue,
} from "../src/index.js";

test("registered plan features define a complete unique plan configuration", () => {
  const values = PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: valueType === "boolean" ? true : null }));
  assert.equal(PlanEntitlementValueRecordSchema.safeParse(values).success, true);
  assert.equal(PlanEntitlementValueRecordSchema.safeParse(values.slice(1)).success, false);
  assert.equal(PlanEntitlementValueRecordSchema.safeParse([...values, values[0]]).success, false);
});

test("feature values must match their registered boolean or nullable nonnegative limit type", () => {
  assert.equal(isRegisteredEntitlementValue("custom_pages", false), true);
  assert.equal(isRegisteredEntitlementValue("custom_pages", 1), false);
  assert.equal(isRegisteredEntitlementValue("website_limit", null), true);
  assert.equal(isRegisteredEntitlementValue("website_limit", 0), true);
  assert.equal(isRegisteredEntitlementValue("website_limit", -1), false);
  assert.equal(isRegisteredEntitlementValue("unregistered_feature", true), false);
});

test("limit descriptions omit internal null wording while nullable limits remain unlimited", () => {
  const limits=PLAN_ENTITLEMENT_FEATURES.filter(feature=>feature.valueType==="limit");
  assert.equal(limits.length,5);
  assert.ok(limits.every(feature=>!feature.description.includes("null means unlimited")));
  assert.equal(isRegisteredEntitlementValue("website_limit",null),true);
  assert.equal(PLAN_ENTITLEMENT_FEATURES.find(feature=>feature.key==="website_limit")?.label,"Website limit");
});

test("grouped plan change contract validates feature values and rejects duplicate feature edits", () => {
  assert.equal(PlanEntitlementBatchUpdateSchema.safeParse({ changes: [{ featureKey: "visitor_analytics", value: true }, { featureKey: "website_limit", value: 3 }], reason: "Launch update" }).success, true);
  assert.equal(PlanEntitlementBatchUpdateSchema.safeParse({ changes: [{ featureKey: "visitor_analytics", value: 1 }] }).success, false);
  assert.equal(PlanEntitlementBatchUpdateSchema.safeParse({ changes: [{ featureKey: "website_limit", value: 3 }, { featureKey: "website_limit", value: 4 }] }).success, false);
});

test("override contracts require reasons and validate scoped targets, values, and date windows", () => {
  const base={featureKey:"custom_pages",value:true,startsAt:"2026-11-26T00:00:00.000Z",expiresAt:"2026-12-26T00:00:00.000Z"};
  assert.equal(EntitlementOverrideCreateSchema.safeParse({...base,planKey:"basic",reason:"Approved exception"}).success,true);
  assert.equal(EntitlementOverrideCreateSchema.safeParse({...base,planKey:"basic"}).success,false);
  assert.equal(CustomerEntitlementOverrideCreateSchema.safeParse({...base,customerUserId:"10000000-0000-4000-8000-000000000001",reason:"Customer accommodation"}).success,true);
  assert.equal(CustomerEntitlementOverrideCreateSchema.safeParse({...base,customerUserId:"10000000-0000-4000-8000-000000000001",reason:"   "}).success,false);
  assert.equal(CustomerEntitlementOverrideCreateSchema.safeParse({...base,customerUserId:"10000000-0000-4000-8000-000000000001",featureKey:"unregistered_feature",reason:"Reason"}).success,false);
  assert.equal(CustomerEntitlementOverrideCreateSchema.safeParse({...base,customerUserId:"10000000-0000-4000-8000-000000000001",startsAt:"2026-12-26T00:00:00.000Z",reason:"Reason"}).success,false);
  const update={value:null,startsAt:base.startsAt,expiresAt:base.expiresAt,reason:"Changed support terms"};
  assert.equal(EntitlementOverrideUpdateSchema.safeParse(update).success,true);
  assert.equal(EntitlementOverrideUpdateSchema.safeParse({...update,reason:" "}).success,false);
  assert.equal(CustomerEntitlementOverrideUpdateSchema.safeParse({...update,value:-1}).success,false);
  assert.equal(EntitlementOverrideCancelSchema.safeParse({reason:"No longer needed"}).success,true);
  assert.equal(EntitlementOverrideCancelSchema.safeParse({}).success,false);
  assert.equal(CustomerEntitlementOverrideCancelSchema.safeParse({reason:"Customer no longer eligible"}).success,true);
});

test("expiry audit events support system actors and preserve scope identity", () => {
  const base={id:"10000000-0000-4000-8000-000000000010",actorUserId:null,action:"override.expired",featureKey:"custom_pages",overrideId:"10000000-0000-4000-8000-000000000011",previousValue:true,nextValue:null,metadata:{scope:"plan",startsAt:"2026-11-25T00:00:00.000Z",expiresAt:"2026-11-26T00:00:00.000Z",processedAt:"2026-11-26T00:00:01.000Z"},occurredAt:"2026-11-26T00:00:01.000Z"};
  assert.equal(EntitlementAuditEventSchema.safeParse({...base,planKey:"free"}).success,true);
  assert.equal(CustomerEntitlementAuditEventSchema.safeParse({...base,customerUserId:"10000000-0000-4000-8000-000000000012",action:"override.expired",metadata:{...base.metadata,scope:"customer"}}).success,true);
});

test("public plan information accepts configurable prices but rejects administrative data", () => {
  const data = {
    pricing: null,
    features: PLAN_ENTITLEMENT_FEATURES,
    plans: (["free", "basic", "premium"] as const).map((planKey) => ({ planKey, displayName: planKey, isActive: true, features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: valueType === "boolean" ? false : null })) })),
  };
  assert.equal(PublicPlanInformationSchema.safeParse(data).success, true);
  assert.equal(PublicPlanInformationSchema.safeParse({ ...data, pricing: [{ planKey: "basic", currency: "ETB", billingPeriod: "month", amount: 100 }] }).success, true);
  assert.equal(PublicPlanInformationSchema.safeParse({ ...data, audit: [] }).success, false);
  assert.equal(PublicPlanInformationSchema.safeParse({ ...data, pricing: [{ planKey: "basic", currency: "ETB", billingPeriod: "week", amount: -1 }] }).success, false);
});
