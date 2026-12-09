import assert from "node:assert/strict";
import { test } from "node:test";
import { customerCanWriteWebsite, customerHasRestrictedTrialWrites } from "./customerAccessPolicy.js";

test("paid grace blocks editing even when a trial or admin editing override exists", () => {
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "grace", trialState: "active", editingAccessEnabled: true }, "content"), false);
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "grace", trialState: "none", editingAccessEnabled: true }, "products"), false);
});

test("active subscriptions, valid trials, and scoped admin editing grants retain their existing write rules", () => {
  assert.equal(customerCanWriteWebsite({ acquisitionType: "self_service", subscriptionState: "active", trialState: "none", editingAccessEnabled: false }, "settings"), true);
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "awaiting_payment", trialState: "active", editingAccessEnabled: false }, "content"), true);
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "awaiting_payment", trialState: "none", editingAccessEnabled: true }, "content"), true);
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "awaiting_payment", trialState: "none", editingAccessEnabled: true }, "publish"), false);
});

test("unpaid and post-grace customers retain only the existing-draft content save path", () => {
  for (const state of [
    { acquisitionType: "self_service", subscriptionState: "awaiting_payment", trialState: "none", editingAccessEnabled: false },
    { acquisitionType: "self_service", subscriptionState: "expired", trialState: "expired", editingAccessEnabled: false },
  ]) {
    assert.equal(customerCanWriteWebsite(state, "content"), true, `${state.subscriptionState} customers can save their draft`);
    assert.equal(customerCanWriteWebsite(state, "publish"), false);
    assert.equal(customerCanWriteWebsite(state, "settings"), false);
    assert.equal(customerCanWriteWebsite(state, "media"), false);
    assert.equal(customerCanWriteWebsite(state, "products"), false);
  }
  assert.equal(customerCanWriteWebsite({ acquisitionType: "self_service", subscriptionState: "grace", trialState: "none", editingAccessEnabled: false }, "content"), false,
    "the existing paid grace editing block remains in force");
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "awaiting_payment", trialState: "expired", editingAccessEnabled: false }, "content"), false,
    "administrator-created accounts remain view-only after an expired trial unless they have a paid subscription");
});

test("only active canonical Test Plan and provenance-verified admin Business Plus bypass trial write restrictions", () => {
  const base = { trialState: "active", subscriptionPlanKey: "premium", subscriptionState: "active", currentPeriodIsAdminBusinessPlusGrant: false };
  assert.equal(customerHasRestrictedTrialWrites({ ...base, currentPeriodIsAdminBusinessPlusGrant: true }), false,
    "an administrator-granted current Premium period is not treated as an ordinary trial");
  assert.equal(customerHasRestrictedTrialWrites({ ...base, subscriptionState: "grace", currentPeriodIsAdminBusinessPlusGrant: true }), true,
    "an administrator grant in grace does not receive the active grant exemption");
  assert.equal(customerHasRestrictedTrialWrites({ ...base, subscriptionState: "expired", currentPeriodIsAdminBusinessPlusGrant: true }), true,
    "an expired administrator grant does not receive the active grant exemption");
  assert.equal(customerHasRestrictedTrialWrites(base), true,
    "an ordinary Premium trial remains restricted without current-period admin grant provenance");
  assert.equal(customerHasRestrictedTrialWrites({ ...base, subscriptionPlanKey: "test_plan" }), false,
    "an active Test Plan keeps its full temporary write access");
  assert.equal(customerHasRestrictedTrialWrites({ ...base, subscriptionPlanKey: "test_plan", subscriptionState: "expired" }), true,
    "an expired Test Plan does not receive the active-plan exemption");
});
