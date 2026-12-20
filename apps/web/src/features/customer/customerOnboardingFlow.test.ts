import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCustomerSlugAvailabilityResult,
  canSubmitCustomerWebsite,
  submitCustomerWebsiteOnce,
  newWebsiteDestination,
  type CustomerSlugAvailability,
} from "@/features/customer/customerOnboardingFlow";

const data = {
  businessName: "Buna",
  businessType: "cafe" as const,
  description: "We do this",
  phone: "+251900005575",
  email: "customer@example.test",
  address: "Addis",
  slug: "buna",
};

function harness(availability: CustomerSlugAvailability = { slug: "buna", status: "available" }) {
  const lock = { current: false };
  const errors: Array<string | undefined> = [];
  const busy: boolean[] = [];
  const navigations: string[] = [];
  const creations: unknown[] = [];
  return {
    lock, errors, busy, navigations, creations,
    run: (create: (input: unknown) => Promise<unknown> = async (input) => { creations.push(input); }, templateId?: "premium-coffee") => submitCustomerWebsiteOnce({
      data, templateId, slug: data.slug, availability, lock,
      setBusy: (value) => busy.push(value),
      setError: (value) => errors.push(value),
      create,
      navigate: (path) => navigations.push(path),
    }),
  };
}

test("a valid available slug stays synchronized with the displayed slug and permits submission", async () => {
  const state = { slug: "buna", status: "available" } as const;
  assert.equal(canSubmitCustomerWebsite("buna", state), true);
  assert.equal(canSubmitCustomerWebsite("another-slug", state), false);
  const flow = harness(state);
  await flow.run();
  assert.equal(flow.creations.length, 1);
  assert.equal((flow.creations[0] as { slug: string }).slug, "buna");
  assert.deepEqual(flow.navigations, ["/customer/dashboard"]);
});

test("selected customer template is included in website creation input", async () => {
  const flow = harness();
  await flow.run(undefined, "premium-coffee");
  assert.equal((flow.creations[0] as { templateId: string }).templateId, "premium-coffee");
});

test("selected generated customer template is included instead of a built-in template", async () => {
  const creations: unknown[] = [];
  await submitCustomerWebsiteOnce({ data, generatedTemplateId: "generated-customer-roastery", slug: data.slug, availability: { slug: data.slug, status: "available" }, lock: { current: false }, setBusy() {}, setError() {}, create: async (input) => { creations.push(input); }, navigate() {} });
  assert.equal((creations[0] as { generatedTemplateId: string }).generatedTemplateId, "generated-customer-roastery");
  assert.equal("templateId" in (creations[0] as object), false);
});

test("a successful availability response updates only the slug that was checked", () => {
  const checking = { slug: "buna", status: "checking" } as const;
  assert.deepEqual(applyCustomerSlugAvailabilityResult(checking, "buna", true), { slug: "buna", status: "available" });
  const newerCheck = { slug: "buna-new", status: "checking" } as const;
  assert.deepEqual(applyCustomerSlugAvailabilityResult(newerCheck, "buna", false), newerCheck);
  assert.equal(canSubmitCustomerWebsite("buna-new", newerCheck), false);
});

test("unavailable slugs block creation with a useful error", async () => {
  const flow = harness({ slug: "buna", status: "taken" });
  await flow.run();
  assert.equal(flow.creations.length, 0);
  assert.match(String(flow.errors.at(-1)), /available address/u);
});

test("creation errors are displayed and do not navigate", async () => {
  const flow = harness();
  await flow.run(async () => { throw Object.assign(new Error("Slug conflict"), { code: "WEBSITE_SLUG_TAKEN" }); });
  assert.match(String(flow.errors.at(-1)), /just taken/u);
  assert.deepEqual(flow.navigations, []);
});

test("loading lock prevents duplicate creation and success navigates once", async () => {
  const flow = harness();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  let calls = 0;
  const create = async () => { calls += 1; await pending; };
  const first = flow.run(create);
  const second = flow.run(create);
  assert.equal(calls, 1);
  assert.equal(flow.busy.at(-1), true);
  finish();
  await Promise.all([first, second]);
  assert.deepEqual(flow.navigations, ["/customer/dashboard"]);
  assert.equal(flow.busy.at(-1), false);
});

test("after creating a website the customer goes straight to its editor", async () => {
  const flow = harness();
  await flow.run(async (input) => { flow.creations.push(input); return { id: "site 1", slug: "buna" }; });
  assert.deepEqual(flow.navigations, ["/customer/websites/site%201/editor"]);
  assert.equal(newWebsiteDestination({ slug: "no-id" }), "/customer/dashboard", "falls back to the dashboard when the response has no id");
});
