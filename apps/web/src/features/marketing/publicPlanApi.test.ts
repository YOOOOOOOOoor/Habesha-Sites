import assert from "node:assert/strict";
import test from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import { parsePublicPlanEnvelope } from "./publicPlanApi.js";

const data = {
  pricing: null,
  features: PLAN_ENTITLEMENT_FEATURES,
  plans: (["free", "basic", "premium"] as const).map((planKey) => ({ planKey, displayName: planKey, isActive: true, features: PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => ({ key, value: valueType === "boolean" ? false : null })) })),
};

test("public plan client unwraps and validates the API success envelope once", () => {
  assert.deepEqual(parsePublicPlanEnvelope({ success: true, data }), data);
  assert.throws(() => parsePublicPlanEnvelope({ success: false, data }));
  assert.throws(() => parsePublicPlanEnvelope({ success: true, data: { plans: [] } }));
});
