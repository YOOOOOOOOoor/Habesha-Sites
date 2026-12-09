import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { env } from "../../config/env.js";
import { createApp } from "../../app.js";

test("public review endpoint rejects a missing product/menu target before database access", async (context) => {
  const server = createServer(createApp({ databasePoolProvider: () => { throw new Error("Invalid request must not reach the database."); } }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/public/websites/luna-cafe/reviews`, {
    method: "POST",
    headers: { origin: env.CORS_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ rating: 5, body: "A lovely experience here." }),
  });

  assert.equal(response.status, 400);
  const body = await response.json() as { code?: string };
  assert.equal(body.code, "VALIDATION_FAILED");
});
