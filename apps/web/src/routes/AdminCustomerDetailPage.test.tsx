import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import test from "node:test";
import { AdminCustomerDetailPage } from "./AdminCustomerDetailPage.js";

test("customer detail keeps the existing URL and renders a useful loading state", () => {
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/admin/customers/00000000-0000-4000-8000-000000000001?section=payments" }, createElement(AdminCustomerDetailPage)));
  assert.match(html, /role="status"/u);
  assert.match(html, /Loading customer/u);
});

test("customer detail defines a persistent responsive summary and URL-backed sections without refetching on section changes", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const routes = await readFile(new URL("../app/router/AppRouter.tsx", import.meta.url), "utf8");
  for (const label of ["Account", "Subscription", "Current plan", "Websites"]) assert.ok(source.includes(`label="${label}"`), label);
  for (const section of ["overview", "websites", "subscription", "payments", "activity", "notifications"]) assert.ok(source.includes(`id: "${section}"`), section);
  assert.match(source, /aria-label="Persistent customer summary"/u);
  assert.match(source, /lg:sticky lg:top-20/u);
  assert.match(source, /flex gap-1 overflow-x-auto/u);
  assert.match(source, /aria-current=\{section === item\.id \? "page"/u);
  assert.match(source, /\?section=\$\{item\.id\}/u);
  assert.match(source, /customer\.createdAt/u);
  assert.match(source, /customer\.trialExpiresAt/u);
  assert.match(source, /Customer not found/u);
  assert.match(source, /failure\.config\?\.url\?\.includes/u);
  assert.match(source, /Customer details could not be loaded/u);
  assert.match(source, /Retry/u);
  assert.match(routes, /path="customers\/:customerId" element=\{<AdminCustomerDetailPage \/>\}/u);
  assert.match(source, /\}, \[customerId, loadAttempt\]\)/u);
  assert.doesNotMatch(source.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[customerId, loadAttempt\]\)/u)?.[0] ?? "", /section/u);
  for (const content of ["Owned websites", "Editing access", "Configurable account trial", "Customer account subscription", "Verified cash payments", "CBE and Telebirr payment requests", "Customer activity", "Customer notification history"]) assert.ok(source.includes(content), content);
});

test("customer detail sections use canonical subscription history and server-paginated activity controls", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../features/admin/adminApi.ts", import.meta.url), "utf8");
  for (const label of ["Current subscription and entitlements", "Subscription periods and lifecycle history", "Renewal preference", "Scheduled downgrade", "Effective entitlements", "Search customer activity", "Filter customer activity by category", "Activity from date", "Activity to date", "Previous", "Next"]) assert.ok(source.includes(label), label);
  assert.match(source, /fetchAdminCustomerSubscriptionHistory\(customerId, \{ limit: 50 \}\)/u);
  assert.match(source, /fetchAdminCustomerSubscriptionSummary\(customerId\)/u);
  assert.match(source, /fetchAdminCustomerSubscriptionHistory/u);
  assert.match(api, /subscription-summary/u);
  assert.match(source, /subscriptionHistory\?\.events/u);
  assert.match(source, /fetchAdminCustomerActivity\(customerId/u);
  assert.match(source, /offset: isActivitySection \? activityPage \* 10 : 0/u);
  assert.match(source, /setActivitySearch\(event\.target\.value\); setActivityPage\(0\)/u);
  assert.match(source, /activityError.*Retry/u);
  assert.match(source, /Loading customer activity/u);
  assert.match(source, /activityResult\.totalItems/u);
  assert.match(source, /activityResult\.totalPages/u);
  assert.match(source, /activityResult\.hasNext/u);
  assert.match(source, /if \(live\) setActivityResult/u);
  assert.doesNotMatch(source, /filteredActivity\.slice|activity\.filter\(/u);
});

test("admin subscription summary distinguishes an applied downgrade from a pending schedule", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  assert.match(source, /scheduledDowngradeAppliedAt \? `Applied/u);
  assert.match(source, /`Pending · \$\{subscriptionSummary\.subscription\.scheduledDowngradePlanKey\}/u);
});

test("admin subscription lifecycle controls use existing protected customer routes", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../features/admin/adminApi.ts", import.meta.url), "utf8");
  for (const label of ["Schedule cancellation", "Reactivate renewal", "Next renewal period", "Schedule downgrade", "Cancel scheduled downgrade"]) assert.ok(source.includes(label), label);
  assert.match(source, /hasPendingDowngrade = Boolean\([\s\S]*scheduledDowngradeAppliedAt/u);
  for (const action of ["cancelAdminCustomerSubscription", "reactivateAdminCustomerSubscription", "changeAdminCustomerBillingPeriod", "scheduleAdminCustomerDowngrade", "cancelAdminCustomerScheduledDowngrade"]) assert.ok(api.includes(action), action);
});

test("account suspension actions reflect account state, require a reason and confirmation, and load real audit entries", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../features/admin/adminApi.ts", import.meta.url), "utf8");
  assert.match(source, /customer\.isActive \? "suspend" : "restore"/u);
  assert.match(source, /Required audit reason to/u);
  assert.match(source, /window\.confirm\(confirmation\)/u);
  assert.match(source, /Subscription time continues/u);
  assert.match(source, /separately suspended by an administrator will remain suspended/u);
  assert.match(source, /transitionAdminCustomerAccount\(customer\.id, action, reason\)/u);
  assert.match(source, /setActivityRefresh\(value => value \+ 1\)/u);
  assert.match(api, /\/\$\{action\}/u);
});

test("admin notification history is read-only, customer-scoped, and paginated", async () => {
  const source = await readFile(new URL("./AdminCustomerDetailPage.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../features/admin/adminApi.ts", import.meta.url), "utf8");
  assert.match(source, /fetchAdminCustomerNotifications\(customerId,\{limit:10,offset:page\*10\}\)/u);
  assert.match(source, /item\.readAt \? "Read" : "Unread"/u);
  assert.match(source, /Created \{date\(item\.createdAt\)\}/u);
  assert.match(source, /Read \$\{date\(item\.readAt\)\}/u);
  assert.match(source, /disabled=\{\(page\+1\)\*10>=result\.total\|\|loading\}/u);
  assert.match(api, /\/admin\/customers\/\$\{encodeURIComponent\(id\)\}\/notifications/u);
  assert.match(api, /CustomerNotificationListQuerySchema\.parse\(params\)/u);
  assert.match(api, /AdminCustomerNotificationsResponseSchema\.parse/u);
});
