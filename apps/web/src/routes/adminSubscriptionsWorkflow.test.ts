import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("administrator plan request history has no approve, reject, or close actions", async () => {
  const source = await readFile(new URL("./AdminSubscriptionsPage.tsx", import.meta.url), "utf8");
  assert.match(source, /Plan request history/u);
  assert.doesNotMatch(source, /Review \/ approve|Reject|Close request|decideAdminPlanRequest|closeAdminPlanRequest/u);
  assert.doesNotMatch(source, /Pending requests require a decision/u);
});

test("subscription and payment queues link to customer workspaces and expose payment purpose", async () => {
  const [subscriptions, payments] = await Promise.all([
    readFile(new URL("./AdminSubscriptionsPage.tsx", import.meta.url), "utf8"),
    readFile(new URL("./AdminPaymentsPage.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(subscriptions, /Subscription details/u);
  assert.match(subscriptions, /\?section=subscription/u);
  assert.match(payments, /p\.requestType === "renewal" \? "Renewal" : "Plan change"/u);
  assert.match(payments, /\?section=\$\{item\.requestType === "renewal" \? "subscription" : "payments"\}/u);
  assert.match(payments, /A pending payment does not change the customer subscription/u);
});

test("Subscriptions is the canonical home for plan administration, pricing, and payment operations", async () => {
  const [subscriptions, router, home] = await Promise.all([
    readFile(new URL("./AdminSubscriptionsPage.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/router/AppRouter.tsx", import.meta.url), "utf8"),
    readFile(new URL("./AdminHomeManagementLayout.tsx", import.meta.url), "utf8"),
  ]);
  for (const label of ["Overview", "plans", "pricing", "payments", "Customer subscriptions", "Plan assignments and requests", "Subscription status", "Period ends", "Manage payment accounts", "Review payments"]) assert.ok(subscriptions.includes(label), `${label} appears in Subscriptions`);
  assert.match(subscriptions, /<AdminPlanFeaturesPage \/>/u);
  assert.match(router, /path="plans" element=\{<Navigate replace to="\/admin\/subscriptions\?tab=plans" \/>\}/u);
  assert.match(router, /path="platform-configuration" element=\{<Navigate replace to="\/admin\/subscriptions\?tab=plans" \/>\}/u);
  assert.doesNotMatch(home, /AdminPlanFeaturesPage/u);
});
