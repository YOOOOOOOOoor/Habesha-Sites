import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";

/**
 * vercel.json serves the web client on Vercel and proxies everything Express owns to the API.
 * These checks keep it in step with what Express does for the same paths.
 */
interface VercelConfig {
  buildCommand: string;
  outputDirectory: string;
  redirects: { source: string; destination: string; statusCode: number }[];
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const config = JSON.parse(readFileSync(resolve(repositoryRoot, "vercel.json"), "utf8")) as VercelConfig;
const API_ORIGIN = "https://habesha-sites-staging.onrender.com";
/** Paths Express answers itself (never the client application's index.html). */
const EXPRESS_PATHS = ["/api/v1/health", "/site/some-cafe", "/media/7b2d3c4e-0000-4000-8000-000000000000", "/admin", "/admin/login", "/robots.txt", "/sitemap.xml"];
const SPA_PATHS = ["/", "/login", "/customer/dashboard", "/gentesyor/login", "/assets/index-abc123.js", "/theme-init.js"];

/** The Vercel source pattern "/:path(<regex>)" or "/(<regex>)" as a JavaScript regular expression. */
function sourcePattern(source: string): RegExp {
  const match = /^\/(?::path)?\((.*)\)$/u.exec(source);
  assert.ok(match, `unsupported header source ${source}`);
  return new RegExp(`^/(?:${match[1]})$`, "u");
}

function headersFor(path: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const rule of config.headers) {
    if (!sourcePattern(rule.source).test(path)) continue;
    for (const header of rule.headers) result.set(header.key.toLowerCase(), header.value);
  }
  return result;
}

async function withApp(run: (baseUrl: string) => Promise<void>) {
  const server = createApp({ mediaStorage: {} as never, templateMediaStorage: {} as never }).listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

test("vercel.json builds the contracts, then the web client, and serves its output", () => {
  assert.equal(config.buildCommand, "npm run build:contracts && npm run build:client");
  assert.equal(config.outputDirectory, "apps/web/dist/client");
});

test("every path Express owns is proxied to the API; everything else falls back to index.html", () => {
  const proxied = config.rewrites.filter((rule) => rule.destination.startsWith("https://"));
  for (const rule of proxied) assert.ok(rule.destination.startsWith(`${API_ORIGIN}/`), rule.destination);
  const sources = config.rewrites.map((rule) => rule.source);
  for (const source of ["/api/:path*", "/site/:path*", "/media/:path*", "/admin/:path*", "/robots.txt", "/sitemap.xml"]) {
    assert.ok(sources.includes(source), `missing rewrite for ${source}`);
  }
  // Public websites are rendered by the API from its own client build: its hashed assets are
  // fetched from Vercel and must fall back to the API when this build does not have them.
  assert.ok(sources.indexOf("/assets/:path*") >= 0 && sources.indexOf("/assets/:path*") < sources.length - 1);
  assert.deepEqual(config.rewrites.at(-1), { source: "/(.*)", destination: "/index.html" });
});

test("client application pages carry exactly the security headers Express sends", async () => {
  await withApp(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/no-such-page`, { headers: { accept: "text/html" } });
    const ignored = new Set(["connection", "content-length", "content-type", "date", "etag", "keep-alive", "x-request-id", "vary"]);
    const expressHeaders = new Map([...response.headers].filter(([key]) => !ignored.has(key)));
    assert.ok(expressHeaders.has("content-security-policy"));
    for (const path of SPA_PATHS) {
      const vercelHeaders = headersFor(path);
      for (const [key, value] of expressHeaders) assert.equal(vercelHeaders.get(key), value, `${key} on ${path}`);
    }
  });
});

test("proxied paths get no security headers from Vercel (the API sends its own)", () => {
  for (const path of EXPRESS_PATHS) {
    const headers = headersFor(path);
    assert.equal(headers.has("content-security-policy"), false, path);
    assert.equal(headers.has("cache-control"), false, path);
  }
});

test("hashed assets are cached for a year; other client files are revalidated", () => {
  assert.equal(headersFor("/assets/index-abc123.js").get("cache-control"), "public, max-age=31536000, immutable");
  for (const path of ["/", "/login", "/theme-init.js", "/index.html"]) assert.equal(headersFor(path).get("cache-control"), "no-cache", path);
});

test("vercel.json redirects match the 301s Express sends", async () => {
  await withApp(async (baseUrl) => {
    for (const path of ["/templates", "/templates/", "/customer/login", "/customer/login/", "/customer/register", "/customer/register/"]) {
      const response = await fetch(`${baseUrl}${path}`, { redirect: "manual" });
      const rule = config.redirects.find((candidate) => candidate.source === path);
      assert.ok(rule, `missing redirect for ${path}`);
      assert.equal(rule.statusCode, response.status, path);
      assert.equal(rule.destination, response.headers.get("location"), path);
    }
  });
});
