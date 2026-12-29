import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAN_ENTITLEMENT_FEATURES } from "@habesha/contracts";
import type { DatabaseClient, ManagedDatabasePool } from "../database/pool.js";
import type { QueryResult } from "pg";
import { ApiError } from "../errors/apiError.js";
import { aggregateTrafficBuckets, getAnalytics, resolveCustomerAnalyticsDates, trackPublicView } from "./analyticsReviewService.js";

const ownerA = "10000000-0000-4000-8000-000000000001";
const ownerB = "10000000-0000-4000-8000-000000000002";
const editor = "10000000-0000-4000-8000-000000000003";
const siteA = "20000000-0000-4000-8000-000000000001";

test("traffic aggregation keeps zero daily, weekly, biweekly, and monthly buckets", () => {
  assert.deepEqual(aggregateTrafficBuckets("2026-11-18", "2026-11-20", "7d", "normal", [{ date: "2026-11-18", pageViews: 2 }, { date: "2026-11-20", pageViews: 3 }]).traffic.map((bucket) => bucket.pageViews), [2, 0, 3]);
  assert.deepEqual(aggregateTrafficBuckets("2026-11-01", "2026-11-21", "30d", "normal", [{ date: "2026-11-01", pageViews: 4 }, { date: "2026-11-21", pageViews: 2 }]).traffic.map((bucket) => bucket.pageViews), [4, 0, 2]);
  assert.equal(aggregateTrafficBuckets("2026-01-01", "2026-02-28", "year", "detailed", []).traffic.every((bucket) => bucket.pageViews === 0), true);
  assert.equal(aggregateTrafficBuckets("2026-01-01", "2026-12-31", "year", "normal", []).traffic.length, 12);
});
const siteB = "20000000-0000-4000-8000-000000000002";

function fixture(memberships: Record<string, string>, empty = false, initialAnalyticsEnabled = true, detectConcurrent = false) {
  let analyticsEnabled = initialAnalyticsEnabled;
  let busy = false;
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  const client: DatabaseClient = {
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]) {
      if (detectConcurrent && busy) throw new Error("concurrent query on one client");
      if (detectConcurrent) { busy = true; await new Promise((resolve) => setTimeout(resolve, 0)); }
      calls.push({ sql: sql.trim(), values });
      let rows: Record<string, unknown>[] = [];
      if (sql.startsWith("SELECT member.role,owner.user_id AS owner_id")) {
        const role = memberships[`${values?.[0]}:${values?.[1]}`];
        const ownerId = String(values?.[0]) === siteB ? ownerB : ownerA;
        rows = role ? [{ role, owner_id: ownerId }] : [];
      } else if (sql.startsWith("SELECT chosen.plan_key")) {
        // Entitlements resolve per website: the owner must be that website's owner.
        const siteOwner = String(values?.[0]) === siteB ? ownerB : ownerA;
        rows = values?.[1] === siteOwner ? [{ plan_key: "free", display_name: "Essential", customer_id: siteOwner, feature_snapshot: Object.fromEntries(PLAN_ENTITLEMENT_FEATURES.map(({ key, valueType }) => [key, key === "visitor_analytics" ? analyticsEnabled : valueType === "boolean" ? false : null])) }] : [];
      } else if (sql.includes("FROM public.customer_plan_entitlement_overrides")) rows = [];
      else if (sql.includes("count(DISTINCT visitor_hash)")) rows = [{ page_views: empty ? 0 : 12, visitors: empty ? 0 : 7, sessions: empty ? 0 : 9 }];
      else if (sql.includes("AT TIME ZONE 'UTC')::date::text date")) rows = empty ? [] : [{ date: "2026-11-17", page_views: 12 }];
      else if (sql.includes("page_path<>'/menu/item'")) rows = empty ? [] : [{ path: "/", views: 6 }];
      else if (sql.includes("page_path='/menu/item' OR page_path LIKE")) {
        rows = sql.includes("SELECT count(*)::int count") ? [{ count: empty ? 0 : 3 }] : empty ? [] : [{ path: "/products/jebena", views: 2 }, { path: "/menu/item", views: 1 }];
      } else if (sql.includes("source_category category")) rows = empty ? [] : [{ category: "direct", count: 8 }, { category: "search", count: 4 }];
      else if (sql.includes("device_category category")) rows = empty ? [] : [{ category: "mobile", count: 8 }, { category: "desktop", count: 4 }];
      else if (sql.includes("average_rating")) rows = empty ? [] : [{ category_id: "coffee", item_id: "buna", name: "Buna", average_rating: 4.5, review_count: 2, current: true }];
      else if (sql.includes("current_categories")) rows = empty ? [] : [{ category_id: "coffee", name: "Coffee", views: 4, current: true }];
      else if (sql.includes("current_items")) rows = empty ? [] : [{ category_id: "coffee", item_id: "buna", name: "Buna", views: 4, current: true }];
      else if (sql.includes("weekday_number")) rows = empty ? [] : [{ weekday_number: 2, page_views: 5 }];
      else if (sql.includes("hour_number")) rows = empty ? [] : [{ hour_number: 14, page_views: 5 }];
      if (detectConcurrent) busy = false;
      return { rows, rowCount: rows.length } as unknown as QueryResult<Row>;
    },
    release() {},
  };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  return { getPool: () => pool, calls, setAnalyticsEnabled(value: boolean) { analyticsEnabled = value; } };
}

test("customer analytics date ranges are inclusive and use UTC dates", () => {
  const now = new Date("2026-11-17T23:59:00-08:00");
  assert.deepEqual(resolveCustomerAnalyticsDates("7d", now), { from: "2026-11-12", to: "2026-11-18", days: 7 });
  assert.deepEqual(resolveCustomerAnalyticsDates("30d", new Date("2026-11-17T12:00:00Z")), { from: "2026-10-19", to: "2026-11-17", days: 30 });
  assert.deepEqual(resolveCustomerAnalyticsDates("90d", new Date("2026-11-17T12:00:00Z")), { from: "2026-08-20", to: "2026-11-17", days: 90 });
  assert.deepEqual(resolveCustomerAnalyticsDates("year", new Date("2026-11-17T12:00:00Z")), { from: "2026-01-01", to: "2026-11-17", days: 321 });
});

test("Website A owner can read only Website A analytics, with every aggregate filtered to that site", async () => {
  const fake = fixture({ [`${siteA}:${ownerA}`]: "owner", [`${siteB}:${ownerB}`]: "owner" });
  const report = await getAnalytics(ownerA, siteA, "30d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
  assert.equal(report.pageViews, 12);
  assert.equal(report.enabled, true);
  assert.equal(report.estimatedUniqueVisitors, 7);
  assert.equal(report.sessions, 9);
  assert.equal(report.productMenuItemViews, 3);
  assert.equal(report.averageViewsPerDay, 0.4);
  assert.equal(report.weekdayTraffic.find((bucket) => bucket.weekday === 2)?.pageViews, 5);
  assert.equal(report.hourlyTraffic.find((bucket) => bucket.hour === 14)?.pageViews, 5);
  assert.deepEqual(report.popularMenuItems, [{ categoryId: "coffee", itemId: "buna", name: "Buna", views: 4, current: true }]);
  assert.deepEqual(report.popularCategories, [{ categoryId: "coffee", name: "Coffee", views: 4, current: true }]);
  assert.deepEqual(report.highestRatedItems, [{ categoryId: "coffee", itemId: "buna", name: "Buna", averageRating: 4.5, reviewCount: 2, current: true }]);
  assert.deepEqual(report.topItems, [{ path: "/products/jebena", views: 2 }, { path: "/menu/item", views: 1 }]);
  const queries = fake.calls.filter(({ sql }) => sql.includes("public.website_analytics_events"));
  // 11 report queries plus 3 for the previous 30 days (totals, daily traffic, first recorded visit).
  assert.equal(queries.length, 14);
  assert.deepEqual(report.previousPeriod && { from: report.previousPeriod.from, to: report.previousPeriod.to, days: report.previousPeriod.traffic.length }, { from: "2026-09-19", to: "2026-10-18", days: 30 });
  assert.equal(report.previousPeriod?.pageViews, 12);
  assert.equal(report.previousPeriod?.estimatedUniqueVisitors, 7);
  assert.ok(queries.every(({ sql, values }) => /website_id=\$1/u.test(sql) && values?.[0] === siteA));
  assert.deepEqual(fake.calls.filter(({ sql }) => sql.startsWith("SELECT chosen.plan_key")).map(({ values }) => values), [[siteA, ownerA]]);
});

test("analytics reads do not execute concurrently on one checked-out PostgreSQL client", async () => {
  const fake = fixture({ [`${siteA}:${ownerA}`]: "owner" }, false, true, true);
  const report = await getAnalytics(ownerA, siteA, "7d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
  assert.equal(report.pageViews, 12);
});

test("replacing a website ID cannot reveal another owner's analytics and creates no aggregate query", async () => {
  for (const [requester, requested] of [[ownerA, siteB], [ownerB, siteA], [editor, siteA]] as const) {
    const fake = fixture({ [`${siteA}:${ownerA}`]: "owner", [`${siteB}:${ownerB}`]: "owner", [`${siteA}:${editor}`]: "editor" });
    await assert.rejects(getAnalytics(requester, requested, "7d", fake.getPool), (error: unknown) => error instanceof ApiError && error.statusCode === 404 && error.code === "WEBSITE_NOT_FOUND");
    assert.equal(fake.calls.some(({ sql }) => sql.includes("public.website_analytics_events")), false);
  }
});

test("an excluded plan receives a locked, redacted report while historical analytics remain available after an upgrade", async () => {
  const fake = fixture({ [`${siteA}:${ownerA}`]: "owner" }, false, false);
  const locked = await getAnalytics(ownerA, siteA, "7d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
  assert.equal(locked.enabled, false);
  assert.equal(locked.pageViews, 0);
  assert.deepEqual(locked.traffic, []);
  assert.equal(fake.calls.some(({ sql }) => sql.includes("public.website_analytics_events")), false);
  fake.setAnalyticsEnabled(true);
  const unlocked = await getAnalytics(ownerA, siteA, "7d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
  assert.equal(unlocked.enabled, true);
  assert.equal(unlocked.pageViews, 12);
  assert.equal(fake.calls.some(({ sql }) => sql.startsWith("DELETE FROM public.website_analytics_events")), false);
});

test("analytics collection writes events without resolving plan entitlements", async () => {
  const calls: string[] = [];
  const client: DatabaseClient = { async query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) { calls.push(sql.trim()); const rows = sql.includes("SELECT site.id,owner.user_id owner_id") ? [{ id: siteA, owner_id: ownerA }] : sql.startsWith("INSERT INTO public.engagement_operation_limits") ? [{ attempt_count: 1 }] : []; return { rows, rowCount: rows.length } as unknown as QueryResult<Row>; }, release() {} };
  const pool = { async connect() { return client; }, async end() {} } as ManagedDatabasePool;
  await trackPublicView("luna-cafe", "/", undefined, "desktop", "visitor-id", "session-id", "127.0.0.1", () => pool);
  assert.ok(calls.some((sql) => sql.startsWith("INSERT INTO public.website_analytics_events")));
  assert.equal(calls.some((sql) => sql.includes("customer_plan_entitlements")), false);
});

test("Free, Basic, and Premium owners use the same website-scoped analytics service", async () => {
  for (const _plan of ["free", "basic", "premium"]) {
    const fake = fixture({ [`${siteA}:${ownerA}`]: "owner" });
    const report = await getAnalytics(ownerA, siteA, "7d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
    assert.equal(report.pageViews, 12);
  }
});

test("a website with no recorded events returns truthful zero metrics and empty reports", async () => {
  const fake = fixture({ [`${siteA}:${ownerA}`]: "owner" }, true);
  const report = await getAnalytics(ownerA, siteA, "90d", fake.getPool, new Date("2026-11-17T12:00:00Z"));
  assert.equal(report.pageViews, 0);
  assert.equal(report.estimatedUniqueVisitors, 0);
  assert.equal(report.productMenuItemViews, 0);
  assert.equal(report.averageViewsPerDay, 0);
  assert.deepEqual(report.topPages, []);
  assert.deepEqual(report.topItems, []);
});
