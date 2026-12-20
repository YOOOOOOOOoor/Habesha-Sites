import assert from "node:assert/strict";
import { test } from "node:test";
import { customerCanWriteWebsite, customerHasRestrictedTrialWrites } from "./customerAccessPolicy.js";

test("paid grace blocks editing even when a trial or admin editing override exists", () => {
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "grace", trialState: "active", editingAccessEnabled: true }, "content"), false);
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "grace", trialState: "none", editingAccessEnabled: true }, "products"), false);
});

test("active subscriptions and live trials allow writes on every website path", () => {
  for (const path of ["content", "publish", "settings", "media", "products"]) {
    assert.equal(customerCanWriteWebsite({ subscriptionState: "active", trialState: "none" }, path), true);
    assert.equal(customerCanWriteWebsite({ subscriptionState: "awaiting_payment", trialState: "active" }, path), true);
  }
});

test("without an active subscription or live trial every website write is blocked", () => {
  // Current rule (customerAccessPolicy.ts): writes need active paid coverage or a live trial. There is no unpaid
  // draft-save path, and the legacy editing_access_enabled grant no longer confers write access.
  for (const state of [
    { subscriptionState: "awaiting_payment", trialState: "none" },
    { subscriptionState: "expired", trialState: "expired" },
    { subscriptionState: "awaiting_payment", trialState: "expired" },
    { subscriptionState: "grace", trialState: "none" },
    { subscriptionState: "manually_deactivated", trialState: "active" },
  ]) {
    for (const path of ["content", "publish", "settings", "media", "products"]) {
      assert.equal(customerCanWriteWebsite(state, path), false, `${state.subscriptionState}/${state.trialState} must not write ${path}`);
    }
  }
  assert.equal(customerCanWriteWebsite({ subscriptionState: "active", trialState: "none", accountActive: false }, "content"), false, "inactive accounts never write");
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

test("a self-registered customer edits their draft for free but cannot publish until they pay", () => {
  for (const trialState of ["none", "expired"]) {
    const draft = { acquisitionType: "self_service", subscriptionState: "awaiting_payment", trialState };
    for (const path of ["content", "settings", "media", "media/upload", "products", "products/abc", "product-categories"]) {
      assert.equal(customerCanWriteWebsite(draft, path), true, `${trialState} draft may write ${path}`);
    }
    for (const path of ["publish", "team", "team/invitations", "reviews"]) {
      assert.equal(customerCanWriteWebsite(draft, path), false, `${trialState} draft must not write ${path}`);
    }
  }
  assert.equal(customerCanWriteWebsite({ acquisitionType: "admin_created", subscriptionState: "awaiting_payment", trialState: "none" }, "content"), false, "administrator-created accounts keep their rules");
  for (const subscriptionState of ["expired", "cancelled", "grace", "manually_deactivated"]) {
    assert.equal(customerCanWriteWebsite({ acquisitionType: "self_service", subscriptionState, trialState: "none" }, "content"), false, `${subscriptionState} stays read-only`);
  }
  assert.equal(customerCanWriteWebsite({ acquisitionType: "self_service", subscriptionState: "awaiting_payment", trialState: "none", accountActive: false }, "content"), false);
});
