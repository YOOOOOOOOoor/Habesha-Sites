import assert from "node:assert/strict";
import { once } from "node:events";
import type { Express } from "express";
import { test } from "node:test";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";

async function withServer(app: Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { server.close(); await once(server, "close"); }
}

test("customer onboarding, slug lookup, dashboard, and creation routes require a session", async () => {
  await withServer(createApp({ trustedProxyCidrs: [] }), async (base) => {
    for (const [path, method] of [
      ["/api/v1/customer/onboarding", "GET"],
      ["/api/v1/customer/onboarding/slug?slug=sample-cafe", "GET"],
      ["/api/v1/customer/dashboard", "GET"],
      ["/api/v1/customer/subscription", "GET"],
      ["/api/v1/customer/subscription/history?customerId=00000000-0000-4000-8000-000000000001", "GET"],
      ["/api/v1/customer/plan-change-requests", "GET"],
      ["/api/v1/customer/account", "GET"],
      ["/api/v1/customer/websites", "POST"],
      ["/api/v1/customer/plan-change-requests", "POST"],
      ["/api/v1/customer/payments/receipts/00000000-0000-4000-8000-000000000001", "DELETE"],
    ] as const) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" },
        ...(method === "POST" ? { body: JSON.stringify({ userId: "attacker", plan: "premium" }) } : {}),
      });
      assert.equal(response.status, 401, `${method} ${path} must require the cookie-authenticated customer`);
      if (path === "/api/v1/customer/onboarding") {
        assert.equal(response.headers.get("cache-control"), "private, no-store");
      }
    }
  });
});

test("customer review library and photo routes require the cookie-authenticated account",async()=>{
 await withServer(createApp({trustedProxyCidrs:[]}),async(base)=>{
  const reviewId="00000000-0000-4000-8000-000000000001";
  for(const [path,method] of [["/api/v1/customer/reviews","GET"],["/api/v1/customer/reviews","POST"],[`/api/v1/customer/reviews/${reviewId}`,"PUT"],[`/api/v1/customer/reviews/${reviewId}`,"DELETE"],["/api/v1/customer/reviews/photos","POST"],[`/api/v1/customer/reviews/photos/${reviewId}`,"GET"]] as const){
   const response=await fetch(`${base}${path}`,{method,headers:{origin:env.CORS_ORIGIN,"content-type":"application/json"},...(method==="POST"||method==="PUT"?{body:JSON.stringify({customerName:"A customer",rating:5})}:{})});
   assert.equal(response.status,401,`${method} ${path} must require a customer session`);
  }
 });
});

test("subscription administration requires an administrator session and unsafe requests retain origin validation", async () => {
  await withServer(createApp({ trustedProxyCidrs: [] }), async (base) => {
    const read = await fetch(`${base}/api/v1/admin/subscriptions/customers`);
    assert.equal(read.status, 401);
    const mutation = await fetch(`${base}/api/v1/admin/subscriptions/requests/00000000-0000-4000-8000-000000000001/decision`, {
      method: "POST", headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ decision: "approve", reason: "review" }),
    });
    assert.equal(mutation.status, 403);
    assert.equal((await mutation.json() as { code: string }).code, "ORIGIN_REJECTED");
  });
});

test("customer progress mutation rejects a foreign browser origin before attempting authentication", async () => {
  await withServer(createApp({ trustedProxyCidrs: [] }), async (base) => {
    const response = await fetch(`${base}/api/v1/customer/onboarding`, {
      method: "PUT",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: JSON.stringify({ step: 4, complete: true, data: {} }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json() as { code: string }).code, "ORIGIN_REJECTED");
  });
});
