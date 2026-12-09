import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "../../app.js";

test("unauthenticated customer analytics requests cannot reach analytics storage", async (context) => {
  const server = createServer(createApp({ databasePoolProvider: () => { throw new Error("Unauthenticated analytics must not query the database."); } }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/websites/20000000-0000-4000-8000-000000000001/analytics?range=7d`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, "UNAUTHENTICATED");
});
