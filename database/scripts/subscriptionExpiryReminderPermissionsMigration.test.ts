import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("subscription expiry reminder permissions grant the app read and append access only",async()=>{
  const sql=await readFile(new URL("../migrations/0065_subscription_expiry_reminder_app_permissions.sql",import.meta.url),"utf8");
  assert.match(sql,/GRANT SELECT, INSERT ON public\.customer_subscription_expiry_reminders TO habesha_sites_app/u);
  assert.doesNotMatch(sql,/GRANT\s+(?:ALL|UPDATE|DELETE)|REVOKE/u);
});
