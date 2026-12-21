import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { createRequireHttps } from "./browserOrigin.js";
import { createProxyDebugLog, trustProxySetting } from "./proxyTrust.js";

async function withServer(app: express.Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** A production login route behind the given trust-proxy setting, as createApp mounts it. */
function productionLoginApp(trust: number | string[] | false, log?: (line: string) => void) {
  const app = express();
  app.set("trust proxy", trust);
  if (log) app.post("/api/v1/auth/login", createProxyDebugLog("auth_login_proxy_debug", log));
  app.post("/api/v1/auth/login", createRequireHttps("production"), (_request, response) => { response.json({ ok: true }); });
  app.use((error: { code?: string }, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    response.status(400).json({ code: error.code });
  });
  return app;
}

test("trust proxy setting uses a hop count, the listed proxies, or nothing", () => {
  assert.equal(trustProxySetting([], undefined), false);
  assert.deepEqual(trustProxySetting(["10.0.0.0/8"], undefined), ["10.0.0.0/8"]);
  assert.equal(trustProxySetting([], 1), 1);
  assert.throws(() => trustProxySetting(["10.0.0.0/8"], 1), /not both/u);
});

test("one trusted hop makes a TLS-terminating proxy's X-Forwarded-Proto count as HTTPS", async () => {
  for (const [trust, forwardedProto, expected] of [
    [false, "https", "HTTPS_REQUIRED"],
    [1, "https", "ok"],
    [1, "http", "HTTPS_REQUIRED"],
    [["203.0.113.7"], "https", "HTTPS_REQUIRED"],
  ] as const) {
    await withServer(productionLoginApp(trust as number | string[] | false), async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/v1/auth/login`, { method: "POST", headers: { "x-forwarded-proto": forwardedProto } });
      const body = await response.json() as { ok?: boolean; code?: string };
      assert.equal(body.ok ? "ok" : body.code, expected, `trust=${JSON.stringify(trust)} proto=${forwardedProto}`);
    });
  }
});

test("one trusted hop takes the client address from the last X-Forwarded-For entry only", async () => {
  const app = express();
  app.set("trust proxy", trustProxySetting([], 1));
  app.get("/ip", (request, response) => { response.json({ ip: request.ip }); });
  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/ip`, { headers: { "x-forwarded-for": "192.0.2.99, 198.51.100.24" } });
    assert.equal((await response.json() as { ip: string }).ip, "198.51.100.24");
  });
});

test("login proxy debug log reports addressing, including for requests the HTTPS check rejects", async () => {
  const lines: string[] = [];
  await withServer(productionLoginApp(false, (line) => lines.push(line)), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.24, 203.0.113.7", "x-forwarded-proto": "https", "x-forwarded-host": "app.example.test", origin: "https://app.example.test", "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@example.test", password: "not-logged" }),
    });
    assert.equal((await response.json() as { code?: string }).code, "HTTPS_REQUIRED");
  });
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]) as Record<string, unknown>;
  assert.equal(entry.event, "auth_login_proxy_debug");
  assert.match(String(entry.remoteAddress), /127\.0\.0\.1/u);
  assert.equal(entry.xForwardedFor, "198.51.100.24, 203.0.113.7");
  assert.equal(entry.xForwardedForEntries, 2);
  assert.equal(entry.xForwardedHost, "app.example.test");
  assert.equal(entry.origin, "https://app.example.test");
  assert.match(String(entry.host), /^127\.0\.0\.1:\d+$/u);
  assert.equal(entry.xForwardedProto, "https");
  assert.equal(entry.secure, false);
  assert.doesNotMatch(lines[0], /not-logged|admin@example/u);
});
