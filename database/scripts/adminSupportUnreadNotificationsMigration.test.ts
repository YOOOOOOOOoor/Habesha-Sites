import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL("../migrations/0066_admin_support_unread_notifications.sql", import.meta.url);

test("0066 preserves the current notification types and adds customer support messages", async () => {
  const [previous, migration] = await Promise.all([
    readFile(new URL("../migrations/0064_subscription_expiry_reminders.sql", import.meta.url), "utf8"),
    readFile(migrationUrl, "utf8"),
  ]);
  const typeList = (sql: string) => sql.match(/CHECK \(notification_type IN \(([\s\S]*?)\)\)/u)?.[1];
  const previousTypes = typeList(previous);
  const newTypes = typeList(migration);

  assert.ok(previousTypes, "0064 must define the currently active notification allowlist");
  assert.ok(newTypes, "0066 must replace the notification allowlist");
  for (const type of previousTypes.matchAll(/'([a-z0-9_]+)'/gu)) {
    assert.ok(newTypes.includes(`'${type[1]}'`), `0066 must preserve ${type[1]}`);
  }
  assert.ok(newTypes.includes("'support_customer_message'"));
  assert.equal([...newTypes.matchAll(/'([a-z0-9_]+)'/gu)].length,
    new Set([...newTypes.matchAll(/'([a-z0-9_]+)'/gu)].map((match) => match[1])).size,
    "notification allowlist must not contain duplicates");
});

test("0066 permits only customer paths generally and UUID admin paths for support messages", async () => {
  const migration = await readFile(migrationUrl, "utf8");
  assert.match(migration, /DROP CONSTRAINT customer_notifications_target_path_check/u);
  assert.match(migration, /target_path IS NULL[\s\S]*?target_path LIKE '\/customer\/%'/u);
  assert.match(migration, /notification_type = 'support_customer_message'[\s\S]*?\^\/admin\/support\/\[0-9a-fA-F\]\{8\}-\[0-9a-fA-F\]\{4\}-\[0-9a-fA-F\]\{4\}-\[0-9a-fA-F\]\{4\}-\[0-9a-fA-F\]\{12\}\$/u);
  assert.doesNotMatch(migration, /OR\s+target_path\s+LIKE\s+'\/admin\/%'/u);
});

test("0066 coalesces unread admin notices but permits a new notice after read", async () => {
  const [migration, application] = await Promise.all([
    readFile(migrationUrl, "utf8"),
    readFile(new URL("../../apps/api/src/customers/engagementService.ts", import.meta.url), "utf8"),
  ]);
  assert.match(migration, /CREATE UNIQUE INDEX customer_notifications_unread_admin_support_conversation_idx[\s\S]*?ON public\.customer_notifications\(user_id, target_path\)[\s\S]*?WHERE notification_type = 'support_customer_message' AND read_at IS NULL/u);
  assert.match(application, /'support_customer_message'[\s\S]*?'\/admin\/support\/'\|\|\$1::text[\s\S]*?ON CONFLICT DO NOTHING/u);
  assert.match(application, /SET read_at=clock_timestamp\(\)[\s\S]*?notification_type='support_customer_message'[\s\S]*?read_at IS NULL/u);
});
