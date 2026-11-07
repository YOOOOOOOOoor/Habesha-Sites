import { access, readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { RequestHandler } from "express";
import type { PublicWebsiteData } from "@habesha/contracts";
import type { PublicWebsiteRenderer } from "./publicWebsiteService.js";

interface RenderModule {
  render(url: string, websiteData: PublicWebsiteData): string | Promise<string>;
}

interface ViteManifestEntry {
  file?: string;
  isEntry?: boolean;
  css?: string[];
  imports?: string[];
  assets?: string[];
}

interface SsrRuntime {
  renderer: PublicWebsiteRenderer;
  clientAssetsDirectory?: string;
  devMiddleware?: RequestHandler;
  close?: () => Promise<void>;
}

const thisDirectory = dirname(fileURLToPath(import.meta.url));
// The source and compiled module both live three levels below apps/web.
const webDirectory = resolve(thisDirectory, "../../../web");

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function extractReactMetadata(markup: string): { head: string; body: string } {
  let body = markup;
  let head = "";

  while (/^<(title|meta|link)\b/i.test(body)) {
    if (/^<title\b/i.test(body)) {
      const closingIndex = body.indexOf("</title>");
      if (closingIndex < 0) break;
      const end = closingIndex + "</title>".length;
      head += body.slice(0, end);
      body = body.slice(end);
    } else {
      const end = body.indexOf(">");
      if (end < 0) break;
      head += body.slice(0, end + 1);
      body = body.slice(end + 1);
    }
  }

  return { head, body };
}

function safeAssetPath(asset: string): string {
  if (!asset || asset.startsWith("/") || asset.split(/[\\/]/).includes("..")) {
    throw new Error("The Vite client manifest contains an unsafe asset path.");
  }
  return asset.replaceAll("\\", "/");
}

function collectManifestAssets(manifest: Record<string, ViteManifestEntry>) {
  const entry = manifest["index.html"];
  if (!entry?.isEntry || !entry.file) {
    throw new Error("The Vite client manifest is missing its index.html entry.");
  }

  const styles = new Set<string>();
  const preloads = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string) => {
    if (visited.has(key)) return;
    visited.add(key);
    const item = manifest[key];
    if (!item) throw new Error(`The Vite client manifest references missing entry ${key}.`);
    for (const css of item.css ?? []) styles.add(safeAssetPath(css));
    for (const asset of item.assets ?? []) safeAssetPath(asset);
    for (const imported of item.imports ?? []) {
      const importedEntry = manifest[imported];
      if (!importedEntry?.file) throw new Error(`The Vite client manifest references missing entry ${imported}.`);
      preloads.add(safeAssetPath(importedEntry.file));
      visit(imported);
    }
  };
  visit("index.html");

  return {
    entryFile: safeAssetPath(entry.file),
    styles: [...styles],
    preloads: [...preloads],
  };
}

function createDocument(markup: string, websiteData: PublicWebsiteData, assets: { entryFile: string; styles: string[]; preloads: string[] }) {
  const metadata = extractReactMetadata(markup);
  const serializedWebsite = escapeAttribute(JSON.stringify(websiteData));
  const stylesheetLinks = assets.styles
    .map((asset) => `<link rel="stylesheet" crossorigin href="/${asset}">`)
    .join("");
  const preloadLinks = assets.preloads
    .map((asset) => `<link rel="modulepreload" crossorigin href="/${asset}">`)
    .join("");

  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="theme-color" content="#f8f7f3">${metadata.head}${stylesheetLinks}${preloadLinks}</head><body><div id="root" data-ssr="true" data-website="${serializedWebsite}">${metadata.body}</div><script type="module" crossorigin src="/${assets.entryFile}"></script></body></html>`;
}

function createDevelopmentDocument(markup: string, websiteData: PublicWebsiteData) {
  const metadata = extractReactMetadata(markup);
  const serializedWebsite = escapeAttribute(JSON.stringify(websiteData));
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="theme-color" content="#f8f7f3">${metadata.head}</head><body><div id="root" data-ssr="true" data-website="${serializedWebsite}">${metadata.body}</div><script type="module" src="/@vite/client"></script><script type="module" src="/src/main.tsx"></script></body></html>`;
}

async function ensureFile(path: string, label: string) {
  try {
    await access(path);
  } catch {
    throw new Error(`Required ${label} is missing at ${path}. Build the web client and SSR bundles before starting the production API.`);
  }
}

async function createProductionRuntime(): Promise<SsrRuntime> {
  const clientAssetsDirectory = resolve(webDirectory, "dist/client");
  const manifestPath = resolve(clientAssetsDirectory, ".vite/manifest.json");
  const ssrBundlePath = resolve(webDirectory, "dist/server/entry-server.js");
  await ensureFile(manifestPath, "Vite client manifest");
  await ensureFile(ssrBundlePath, "Vite SSR bundle");

  let manifest: Record<string, ViteManifestEntry>;
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, ViteManifestEntry>;
  } catch {
    throw new Error(`The Vite client manifest at ${manifestPath} is not valid JSON.`);
  }

  const assets = collectManifestAssets(manifest);
  const allAssets = [assets.entryFile, ...assets.styles, ...assets.preloads];
  for (const asset of allAssets) {
    const resolvedPath = resolve(clientAssetsDirectory, asset);
    if (!resolvedPath.startsWith(`${clientAssetsDirectory}${sep}`)) {
      throw new Error("The Vite client manifest resolves outside the client asset directory.");
    }
    await ensureFile(resolvedPath, `client asset ${asset}`);
  }

  const loaded = (await import(pathToFileURL(ssrBundlePath).href)) as RenderModule;
  if (typeof loaded.render !== "function") {
    throw new Error(`The Vite SSR bundle at ${ssrBundlePath} does not export render(url, websiteData).`);
  }

  return {
    clientAssetsDirectory: resolve(clientAssetsDirectory, "assets"),
    renderer: {
      async render(url, websiteData) {
        const markup = await loaded.render(url, websiteData);
        return createDocument(markup, websiteData, assets);
      },
    },
  };
}

async function createDevelopmentRuntime(): Promise<SsrRuntime> {
  const { createServer } = await import("vite");
  const vite = await createServer({
    configFile: resolve(webDirectory, "vite.config.ts"),
    root: webDirectory,
    server: { middlewareMode: true },
    appType: "custom",
  });

  return {
    devMiddleware: vite.middlewares as unknown as RequestHandler,
    close: () => vite.close(),
    renderer: {
      async render(url, websiteData) {
        const loaded = (await vite.ssrLoadModule("/src/entry-server.tsx")) as RenderModule;
        if (typeof loaded.render !== "function") {
          throw new Error("Vite's SSR module does not export render(url, websiteData).");
        }
        const markup = await loaded.render(url, websiteData);
        return createDevelopmentDocument(markup, websiteData);
      },
    },
  };
}

export async function createSsrRuntime(environment: "development" | "test" | "production"): Promise<SsrRuntime> {
  if (environment === "production") return createProductionRuntime();
  if (environment === "development") return createDevelopmentRuntime();
  return {
    renderer: {
      render() {
        throw new Error("The test runtime requires an injected public website renderer.");
      },
    },
  };
}
