import assert from "node:assert/strict";
import { test } from "node:test";
import { CustomerOnboardingStateSchema } from "@habesha/contracts";
import { apiSuccessDataOf, customerDestination, customerSlugMessage, prepareCustomerOnboardingProgress, shouldAutosaveCustomerProgress } from "@/features/customer/customerApiResponse";
import { cleanAdminPlanCustomerParams } from "@/features/customer/subscriptionApi";

const incomplete = { step: 1, data: {}, complete: false, hasWebsite: false };
const completed = { step: 4, data: {}, complete: true, hasWebsite: true };

test("unwraps the Axios response envelope exactly once for incomplete onboarding", () => {
  const axiosResponse = { data: { success: true, data: incomplete } };
  const state = CustomerOnboardingStateSchema.parse(apiSuccessDataOf(axiosResponse.data));
  assert.deepEqual(state, incomplete);
  assert.equal(customerDestination(state), "/customer/onboarding");
});

test("preserves completed and existing website state from the response envelope", () => {
  for (const state of [completed, { ...incomplete, hasWebsite: true }]) {
    const axiosResponse = { data: { success: true, data: state } };
    const parsed = CustomerOnboardingStateSchema.parse(apiSuccessDataOf(axiosResponse.data));
    assert.deepEqual(parsed, state);
    assert.equal(customerDestination(parsed), "/customer/dashboard");
  }
});

test("does not turn failed or empty envelopes into valid onboarding progress", () => {
  assert.throws(() => CustomerOnboardingStateSchema.parse(apiSuccessDataOf({ success: false })));
  assert.throws(() => CustomerOnboardingStateSchema.parse(apiSuccessDataOf({ success: true, data: undefined })));
});

test("admin customer plan filters omit empty optional query values", () => {
  assert.deepEqual(cleanAdminPlanCustomerParams({ q: "", planKey: "", limit: 50, offset: 0 }), { limit: 50, offset: 0 });
  assert.deepEqual(cleanAdminPlanCustomerParams({ q: " owner ", planKey: "premium" }), { q: " owner ", planKey: "premium" });
});

test("Begin setup does not autosave the blank business step; choosing a type does", () => {
  assert.equal(shouldAutosaveCustomerProgress(1, { businessType: "cafe" }, "invalid"), false);
  assert.equal(shouldAutosaveCustomerProgress(2, {}, "invalid"), false);
  assert.equal(shouldAutosaveCustomerProgress(2, { businessType: "restaurant" }, "invalid"), true, "the type is the first answer, so it is kept");
});

test("onboarding progress omits an empty slug, rejects malformed slugs, and keeps valid slugs", () => {
  assert.deepEqual(prepareCustomerOnboardingProgress({ step: 2, data: { businessType: "cafe", slug: "" } }), { step: 2, data: { businessType: "cafe" } });
  assert.throws(() => prepareCustomerOnboardingProgress({ step: 3, data: { slug: "bad--slug" } }));
  assert.deepEqual(prepareCustomerOnboardingProgress({ step: 3, data: { slug: "valid-slug" } }), { step: 3, data: { slug: "valid-slug" } });
  assert.equal(shouldAutosaveCustomerProgress(3, { slug: "valid-slug" }, "available"), true);
  assert.equal(shouldAutosaveCustomerProgress(3, { slug: "valid-slug" }, "taken"), false);
});

test("slug availability states provide a clear field-level message", () => {
  assert.equal(customerSlugMessage(undefined, "invalid"), "Enter a website address to continue.");
  assert.equal(customerSlugMessage("luna-cafe", "taken"), "That address is already in use. Try another.");
  assert.equal(customerSlugMessage("luna-cafe", "error"), "We couldn’t check this address. Check your connection and try again.");
  assert.equal(customerSlugMessage("luna-cafe", "available"), "Available — your page will be /site/luna-cafe");
});
