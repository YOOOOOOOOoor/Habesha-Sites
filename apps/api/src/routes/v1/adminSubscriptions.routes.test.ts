import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("admin plan request decision and close endpoints are removed", async () => {
  const source = await readFile(new URL("./adminSubscriptions.routes.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /requests\/:requestId\/(decision|close)/u);
  assert.doesNotMatch(source, /decideAdminPlanRequest|closeAdminPlanRequest|PlanChangeDecisionSchema|PlanChangeCloseSchema/u);
});

test("admin pricing routes expose recurring price and promotion management behind admin auth and CSRF", async()=>{
  const source=await readFile(new URL("./adminSubscriptions.routes.ts",import.meta.url),"utf8");
  assert.match(source,/router\.put\("\/plans\/:planKey\/recurring-prices",requireSessionCsrf/u);
  assert.match(source,/router\.get\("\/promotions"/u);
  assert.match(source,/router\.post\("\/promotions",requireSessionCsrf/u);
  assert.match(source,/router\.post\("\/promotions\/:promotionId\/deactivate",requireSessionCsrf/u);
});
