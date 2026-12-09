import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const migration = await readFile(new URL("../migrations/0045_backfill_subscription_event_period_links.sql", import.meta.url), "utf8");
const previousMigration = await readFile(new URL("../migrations/0044_account_subscription_periods.sql", import.meta.url), "utf8");
const fixture = await readFile(new URL("./fixtures/0044_backfill_legacy_data.sql", import.meta.url), "utf8");

type Period = { id: string; eventId: string | null; customerId: string; planKey: string };
type Event = { id: string; customerId: string; planKey: string };
type Link = { eventId: string; periodId: string; customerId: string; planKey: string };

const fixtureRows: Array<{ eventId: string; customerId: string; planKey: string }> = [
  { eventId: "60000000-0000-4000-8000-000000000001", customerId: "10000000-0000-4000-8000-000000000002", planKey: "basic" },
  { eventId: "60000000-0000-4000-8000-000000000002", customerId: "10000000-0000-4000-8000-000000000002", planKey: "basic" },
  { eventId: "60000000-0000-4000-8000-000000000003", customerId: "10000000-0000-4000-8000-000000000003", planKey: "premium" },
  { eventId: "60000000-0000-4000-8000-000000000004", customerId: "10000000-0000-4000-8000-000000000008", planKey: "basic" },
];

// Small source-level contract model for scenarios that the migration's static
// SQL assertions below also verify. It does not execute PostgreSQL or the SQL.
function backfillSpec(periods: Period[], events: Event[], existing: Link[]): Link[] {
  const eventById = new Map(events.map((event) => [event.id, event]));
  const periodsByEvent = new Map<string, Period[]>();
  for (const period of periods) {
    if (!period.eventId) continue;
    const event = eventById.get(period.eventId);
    if (!event) throw new Error(`missing event ${period.eventId}`);
    if (event.customerId !== period.customerId || event.planKey !== period.planKey) {
      throw new Error(`identity mismatch for event ${period.eventId}`);
    }
    const rows = periodsByEvent.get(period.eventId) ?? [];
    rows.push(period);
    periodsByEvent.set(period.eventId, rows);
  }
  for (const [eventId, rows] of periodsByEvent) {
    if (rows.length > 1) throw new Error(`event ${eventId} is associated with multiple periods`);
  }

  const existingByEvent = new Map(existing.map((link) => [link.eventId, link]));
  for (const [eventId, [period]] of periodsByEvent) {
    const link = existingByEvent.get(eventId);
    if (link && (link.periodId !== period!.id || link.customerId !== period!.customerId || link.planKey !== period!.planKey)) {
      throw new Error(`conflicting existing link for event ${eventId}`);
    }
  }

  const result = [...existing];
  for (const [eventId, [period]] of periodsByEvent) {
    if (!existingByEvent.has(eventId)) {
      result.push({ eventId, periodId: period!.id, customerId: period!.customerId, planKey: period!.planKey });
    }
  }
  return result;
}

function fixturePeriods(): Period[] {
  return fixtureRows.map((row, index) => ({ id: `fixture-period-${index + 1}`, eventId: row.eventId, customerId: row.customerId, planKey: row.planKey }));
}

function fixtureEvents(): Event[] {
  return fixtureRows.map(({ eventId: id, customerId, planKey }) => ({ id, customerId, planKey }));
}

test("0045 backfills four missing links from committed fixture periods", () => {
  for (const { eventId, customerId, planKey } of fixtureRows) {
    assert.ok(fixture.includes(eventId), `fixture includes event ${eventId}`);
    assert.ok(fixture.includes(customerId), `fixture includes customer ${customerId}`);
  }
  const links = backfillSpec(fixturePeriods(), fixtureEvents(), []);
  assert.equal(links.length, 4);
  assert.deepEqual(links.map(({ eventId, customerId, planKey }) => ({ eventId, customerId, planKey })), fixtureRows);

  assert.match(migration,/INSERT INTO public\.customer_subscription_event_period_links\(event_id,period_id,customer_id,plan_key\)\s+SELECT period\.source_event_id,period\.id,period\.customer_id,period\.plan_key\s+FROM public\.customer_subscription_periods period\s+JOIN public\.customer_subscription_events event/u);
  assert.match(migration,/ON CONFLICT \(event_id\) DO NOTHING/u);
});

test("0045 leaves an exact existing link unchanged and makes no changes to source history", () => {
  const [period] = fixturePeriods();
  const [event] = fixtureEvents();
  const existing: Link[] = [{ eventId: period!.eventId!, periodId: period!.id, customerId: period!.customerId, planKey: period!.planKey }];
  const before = structuredClone({ periods: [period], events: [event], links: existing });
  const result = backfillSpec([period!], [event!], existing);
  assert.deepEqual(result, existing);
  assert.deepEqual({ periods: [period], events: [event], links: existing }, before);
  assert.doesNotMatch(migration,/\b(?:UPDATE|DELETE\s+FROM)\s+public\.(?:customer_subscription_periods|customer_subscription_events|customer_payment_requests|admin_cash_payments)\b/iu);
  assert.doesNotMatch(migration,/\b(?:UPDATE|DELETE\s+FROM)\s+public\.customer_subscription_event_period_links\b/iu);
});

test("0045 rejects an existing link that points to a different period, customer, or plan", () => {
  const [period] = fixturePeriods();
  const [event] = fixtureEvents();
  const baseLink: Link = { eventId: period!.eventId!, periodId: period!.id, customerId: period!.customerId, planKey: period!.planKey };
  for (const conflicting of [
    { ...baseLink, periodId: "other-period" },
    { ...baseLink, customerId: "other-customer" },
    { ...baseLink, planKey: "premium" },
  ]) {
    assert.throws(() => backfillSpec([period!], [event!], [conflicting]), /conflicting existing link/u);
  }
  assert.match(migration,/\(link\.period_id,link\.customer_id,link\.plan_key\)\s+IS DISTINCT FROM \(period\.id,period\.customer_id,period\.plan_key\)/u);
  assert.match(migration,/existing link for event % points to period %/u);
});

test("0045 rejects missing events, event identity mismatches, and duplicate event periods", () => {
  const [period] = fixturePeriods();
  const [event] = fixtureEvents();
  assert.throws(() => backfillSpec([period!], [], []), /missing event/u);
  assert.throws(() => backfillSpec([period!], [{ ...event!, customerId: "other-customer" }], []), /identity mismatch/u);
  assert.throws(() => backfillSpec([period!], [{ ...event!, planKey: "premium" }], []), /identity mismatch/u);
  assert.throws(() => backfillSpec([period!, { ...period!, id: "duplicate-period" }], [event!], []), /multiple periods/u);

  assert.match(migration,/period % references missing event %/u);
  assert.match(migration,/different customer or plan identities/u);
  assert.match(migration,/associated with multiple periods/u);
});

test("0045 reads committed periods directly and avoids the 0044 data-modifying CTE visibility bug", () => {
  const executableSql = migration.replace(/--[^\r\n]*/gu, "");
  assert.match(previousMigration,/\), inserted AS \([\s\S]*INSERT INTO public\.customer_subscription_event_period_links[\s\S]*FROM inserted JOIN public\.customer_subscription_periods period ON period\.id=inserted\.id/u);
  assert.doesNotMatch(executableSql,/^\s*WITH\b|\bRETURNING\b/gimu);
  assert.match(migration,/FROM public\.customer_subscription_periods period\s+JOIN public\.customer_subscription_events event/u);
  assert.doesNotMatch(migration,/FROM inserted\s+JOIN public\.customer_subscription_periods/u);
});
