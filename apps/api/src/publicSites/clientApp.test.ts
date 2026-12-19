import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Express } from "express";
import { createApp } from "../app.js";
import { createClientAppRouter } from "./clientApp.js";

const INDEX_HTML = "<!doctype html><html><body><div id=\"root\">client-app-shell</div></body></html>";

async function withClientRoot(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "habesha-client-app-"));
  try {
    await writeFile(join(root, "index.html"), INDEX_HTML);
    await writeFile(join(root, "theme-init.js"), "window.__themeInit = true;");
    await writeFile(join(root, ".env"), "SECRET=never-served");
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets", "index-abc123.js"), "console.log('asset');");
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function withServer(app: Express, run: (baseUrl: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function withClientApp(run: (baseUrl: string) => Promise<void>) {
  await withClientRoot(async (root) => {
    const clientAppRouter = await createClientAppRouter(root);
    const app = createApp({
      clientAppRouter,
      databasePoolProvider: () => {
        throw new Error("The client app tests must not touch a database.");
      },
    });
    await withServer(app, run);
  });
}

const html = { accept: "text/html,application/xhtml+xml" };

test("client app router fails fast when the built index.html is missing", async () => {
  const root = await mkdtemp(join(tmpdir(), "habesha-client-app-empty-"));
  try {
    await assert.rejects(() => createClientAppRouter(root), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("browser navigations to client-side routes receive index.html without caching", async () => {
  await withClientApp(async (baseUrl) => {
    // Admin pages are the app's not-found page (404) for visitors without an administrator session.
    for (const [path, status] of [["/", 200], ["/admin", 404], ["/admin/customers/123", 404], ["/customer/websites", 200], ["/login", 200], ["/gentesyor/login", 200]] as const) {
      const response = await fetch(`${baseUrl}${path}`, { headers: html });
      assert.equal(response.status, status, path);
      assert.match(response.headers.get("content-type") ?? "", /^text\/html/u, path);
      assert.equal(response.headers.get("cache-control"), "no-cache", path);
      assert.equal(await response.text(), INDEX_HTML, path);
    }
  });
});

test("the retired /templates gallery permanently redirects to the homepage Templates section", async () => {
  await withClientApp(async (baseUrl) => {
    for (const [path, location] of [
      ["/templates", "/#templates"],
      ["/templates/", "/#templates"],
      ["/templates?utm_source=old-link", "/?utm_source=old-link#templates"],
    ] as const) {
      // The hash tells the homepage to scroll to the section; the homepage then removes it with
      // history.replaceState, so the address bar ends on "/" (see AppRouter.test.tsx).
      const response = await fetch(`${baseUrl}${path}`, { headers: html, redirect: "manual" });
      assert.equal(response.status, 301, path);
      assert.equal(response.headers.get("location"), location, path);
      assert.doesNotMatch(await response.text(), /client-app-shell/u, path);
    }
    // Template previews stay client routes.
    const preview = await fetch(`${baseUrl}/templates/cafe-bakery/butter-crumb`, { headers: html, redirect: "manual" });
    assert.equal(preview.status, 200);
    assert.equal(await preview.text(), INDEX_HTML);
  });
});

test("root files copied from apps/web/public are served, but dotfiles are not", async () => {
  await withClientApp(async (baseUrl) => {
    const script = await fetch(`${baseUrl}/theme-init.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /javascript/u);
    assert.equal(script.headers.get("cache-control"), "no-cache");
    assert.equal(await script.text(), "window.__themeInit = true;");

    // Denied dotfiles fall through: a browser gets the app shell, never the file.
    const dotfileNavigation = await fetch(`${baseUrl}/.env`, { headers: html });
    assert.doesNotMatch(await dotfileNavigation.text(), /never-served/u);
    const dotfileFetch = await fetch(`${baseUrl}/.env`, { headers: { accept: "application/json" } });
    assert.equal(dotfileFetch.status, 404);
    assert.doesNotMatch(await dotfileFetch.text(), /never-served/u);
  });
});

test("reserved paths never fall back to index.html", async () => {
  await withClientApp(async (baseUrl) => {
    for (const path of [
      "/api",
      "/api/v1/does-not-exist",
      "/media/not-a-uuid",
      "/assets/index-abc123.js",
      "/assets/missing.js",
    ]) {
      const response = await fetch(`${baseUrl}${path}`, { headers: html });
      const body = await response.text();
      assert.equal(response.status, 404, path);
      assert.doesNotMatch(body, /client-app-shell/u, path);
    }
  });
});

test("non-HTML and non-GET requests to unknown paths keep the JSON 404", async () => {
  await withClientApp(async (baseUrl) => {
    const json = await fetch(`${baseUrl}/admin/unknown`, { headers: { accept: "application/json" } });
    assert.equal(json.status, 404);
    assert.match(json.headers.get("content-type") ?? "", /application\/json/u);

    const post = await fetch(`${baseUrl}/admin`, { method: "POST", headers: html });
    assert.equal(post.status, 404);
    assert.doesNotMatch(await post.text(), /client-app-shell/u);
  });
});

test("HEAD navigations are answered like GET", async () => {
  await withClientApp(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/customer`, { method: "HEAD", headers: html });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html/u);
  });
});
