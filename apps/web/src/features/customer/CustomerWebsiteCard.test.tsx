import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { test } from "node:test";
import { CustomerDashboardSchema } from "@habesha/contracts";
import { CustomerPortalContext } from "@/app/providers/CustomerPortalContext";
import { CustomerWebsiteCard } from "./CustomerWebsiteCard";
import { CustomerDashboardPage } from "@/routes/CustomerDashboardPage";

const baseWebsite = {
  id: "00000000-0000-4000-8000-000000000001", slug: "mooli-cafe", businessName: "Mooli Cafe",
  status: "active", lifecycleState: "active", expiresAt: null, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-02-01T00:00:00.000Z", revision: 3, published: true, publishedAt: "2026-01-15T00:00:00.000Z", membershipRole: "owner",
  access: {
    account: { status: "paid_active", subscriptionExpiresAt: "2027-01-01T00:00:00.000Z", graceEndsAt: null, trialExpiresAt: null },
    website: { status: "publicly_accessible", expiresAt: null },
    editing: { available: true, reason: "available" }, publishing: { available: true, reason: "available" },
  },
} as const;

function website(overrides: Record<string, unknown> = {}) {
  const accessOverrides = (overrides.access ?? {}) as Record<string, Record<string, unknown>>;
  const dashboard = CustomerDashboardSchema.parse({
    customer: { displayName: "Customer", email: "customer@example.com" },
    plan: { key: "basic", name: "Basic", websiteLimit: 5 }, websiteUsage: { used: 1, limit: 5, canCreate: true },
    onboardingComplete: true, websites: [{ ...baseWebsite, ...overrides, access: {
      ...baseWebsite.access, ...accessOverrides,
      account: { ...baseWebsite.access.account, ...accessOverrides.account },
      website: { ...baseWebsite.access.website, ...accessOverrides.website },
      editing: { ...baseWebsite.access.editing, ...accessOverrides.editing },
      publishing: { ...baseWebsite.access.publishing, ...accessOverrides.publishing },
    } }],
  });
  return dashboard.websites[0]!;
}

function card(site = website()) {
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { origin: "http://localhost:5173" } } });
  return renderToStaticMarkup(createElement(StaticRouter, { location: "/customer/dashboard" }, createElement(CustomerWebsiteCard, { website: site })));
}

test("CustomerWebsiteCard presents every account coverage state in customer language", () => {
  const cases = [
    ["paid_active", "Paid subscription active"], ["paid_grace", "Paid grace period"],
    ["paid_expired", "Paid subscription expired"], ["trial_active", "Trial active"],
    ["trial_expired", "Trial expired"], ["account_suspended", "Account suspended"],
    ["no_active_coverage", "No active coverage"], ["owner_unavailable", "Account unavailable"],
  ] as const;
  for (const [status, label] of cases) {
    const html = card(website({ access: { ...baseWebsite.access, account: { ...baseWebsite.access.account, status } } }));
    assert.match(html, new RegExp(label, "u"), status);
    assert.doesNotMatch(html, new RegExp(status, "u"), "enum should not be exposed");
  }
});

test("CustomerWebsiteCard presents each website status and only links publicly accessible sites", () => {
  const cases = [
    ["publicly_accessible", "Published and publicly accessible", true],
    ["unpublished", "Unpublished", false], ["administrator_suspended", "Suspended by an administrator", false],
    ["account_expiry_suspension", "Unavailable because account coverage ended", false],
    ["website_expired", "Website unavailable", false], ["account_restricted", "Restricted by account status", false],
    ["owner_unavailable", "Account unavailable", false],
  ] as const;
  for (const [status, label, publicLink] of cases) {
    const html = card(website({ access: { ...baseWebsite.access, website: { status, expiresAt: status === "website_expired" ? "2026-01-31T00:00:00.000Z" : null } } }));
    assert.match(html, new RegExp(label, "u"), status);
    assert.equal(html.includes("Open public site"), publicLink, status);
  }
});

test("CustomerWebsiteCard shows availability, explains restrictions, and gates edit actions", () => {
  const available = card();
  assert.match(available, /Editing: Available/u);
  assert.match(available, /Publishing: Available/u);
  assert.match(available, /Edit website/u);
  const restricted = card(website({ access: { ...baseWebsite.access, editing: { available: false, reason: "paid_grace" }, publishing: { available: false, reason: "paid_grace" } } }));
  assert.match(restricted, /Editing: Unavailable/u);
  assert.match(restricted, /Editing is paused during the paid grace period/u);
  assert.match(restricted, /Publishing: Unavailable/u);
  assert.match(restricted, /Publishing is paused during the paid grace period/u);
  assert.doesNotMatch(restricted, /Edit website/u);
});

test("CustomerWebsiteCard keeps owner, editor, and viewer actions permission-controlled", () => {
  const owner = card(website());
  assert.match(owner, /Edit website/u); assert.match(owner, /Settings/u); assert.match(owner, /Team/u);
  assert.match(owner, /Analytics/u); assert.match(owner, /Reviews/u);
  const editor = card(website({ membershipRole: "editor", access: { ...baseWebsite.access, publishing: { available: false, reason: "membership_not_owner" } } }));
  assert.match(editor, /Edit website/u); assert.match(editor, /Only the website owner can publish changes/u);
  assert.doesNotMatch(editor, /Settings|Team|Analytics|Reviews/u);
  const viewer = card(website({ membershipRole: "viewer", access: { ...baseWebsite.access, editing: { available: false, reason: "membership_read_only" }, publishing: { available: false, reason: "membership_not_owner" } } }));
  assert.match(viewer, /View website/u); assert.match(viewer, /Your website access is read-only/u);
  assert.doesNotMatch(viewer, /Edit website|Settings|Team|Analytics|Reviews/u);
});

test("CustomerWebsiteCard shows supplied dates and omits dates returned as null", () => {
  const supplied = card(website({ access: { account: { status: "paid_grace", subscriptionExpiresAt: "2026-03-01T00:00:00.000Z", graceEndsAt: "2026-03-08T00:00:00.000Z", trialExpiresAt: null }, website: { status: "website_expired", expiresAt: "2026-02-01T00:00:00.000Z" } } }));
  assert.match(supplied, /Subscription expiry/u); assert.match(supplied, /Grace period ends/u); assert.match(supplied, /Website expiry/u);
  assert.doesNotMatch(supplied, /Trial expires/u);
  const empty = card(website({ access: { account: { status: "trial_active", subscriptionExpiresAt: null, graceEndsAt: null, trialExpiresAt: null }, website: { status: "unpublished", expiresAt: null } } }));
  assert.doesNotMatch(empty, /Subscription expiry|Grace period ends|Trial expires|Website expiry/u);
});

test("customer dashboard preserves usage, creation availability, and limit messaging", () => {
  const dashboard = CustomerDashboardSchema.parse({
    customer: { displayName: "Customer", email: "customer@example.com" },
    plan: { key: "basic", name: "Basic", websiteLimit: 5 },
    websiteUsage: { used: 5, limit: 5, canCreate: false }, onboardingComplete: true,
    websites: [website()],
  });
  const html = renderToStaticMarkup(createElement(StaticRouter, { location: "/customer/dashboard" }, createElement(CustomerPortalContext.Provider, {
    value: { dashboard, notifications: [], unreadCount: 0, loading: false, retry() {}, refreshNotifications: async () => {} } as never,
  }, createElement(CustomerDashboardPage))));
  assert.match(html, /5 of 5/u);
  assert.match(html, /You have reached the website limit on your current plan/u);
  assert.match(html, /To create another website, upgrade your plan/u);
  assert.doesNotMatch(html, /existing websites? (?:will|may) be (?:deleted|suspended)/iu);
  assert.doesNotMatch(html, /Create website/u);
});
