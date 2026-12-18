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
  /** Built web client root (index.html and files copied from apps/web/public); production only. */
  clientRootDirectory?: string;
  devMiddleware?: RequestHandler;
  close?: () => Promise<void>;
}

const thisDirectory = dirname(fileURLToPath(import.meta.url));
const publicSiteLoaderStyles = '<style id="public-site-loader-critical">html,body{margin:0;min-height:100%;}body.public-site-loading{min-width:320px;min-height:100vh;background:#f8f7f3;color:#28342d;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}body.public-site-loading #root{visibility:hidden;animation:public-site-root-fallback 0s linear 2s forwards;}body.public-site-loading #public-site-loader{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;gap:12px;flex-direction:column;background:#f8f7f3;color:#28342d;font-size:15px;letter-spacing:.01em;animation:public-site-loader-fallback 0s linear 2s forwards;}body.public-site-loading #public-site-loader::before{width:24px;height:24px;box-sizing:border-box;border:2px solid #d9ddd8;border-top-color:#486454;border-radius:50%;content:"";animation:public-site-spin .8s linear infinite;}@keyframes public-site-spin{to{transform:rotate(360deg);}}@keyframes public-site-root-fallback{to{visibility:visible;}}@keyframes public-site-loader-fallback{to{visibility:hidden;opacity:0;}}@media(prefers-reduced-motion:reduce){body.public-site-loading #public-site-loader::before{animation:none;}}</style>';
const publicSiteLoaderMarkup = '<div id="public-site-loader" role="status" aria-live="polite" aria-atomic="true">Loading website...</div>';
const referenceFontMarkup = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link id="public-site-font-stylesheet" rel="stylesheet" media="print" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700;1,9..40,400&family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,400&family=Manrope:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap">';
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

  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="icon" href="data:,"><meta name="theme-color" content="#f8f7f3">${publicSiteLoaderStyles}${referenceFontMarkup}${metadata.head}${stylesheetLinks}${preloadLinks}</head><body class="public-site-loading">${publicSiteLoaderMarkup}<div id="root" data-ssr="true" data-public-site-loading="true" data-website="${serializedWebsite}">${metadata.body}</div><script type="module" crossorigin src="/${assets.entryFile}"></script></body></html>`;
}

function createDevelopmentDocument(markup: string, websiteData: PublicWebsiteData) {
  const metadata = extractReactMetadata(markup);
  const serializedWebsite = escapeAttribute(JSON.stringify(websiteData));
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="icon" href="data:,"><meta name="theme-color" content="#f8f7f3">${publicSiteLoaderStyles}${referenceFontMarkup}${metadata.head}</head><body class="public-site-loading">${publicSiteLoaderMarkup}<div id="root" data-ssr="true" data-public-site-loading="true" data-website="${serializedWebsite}">${metadata.body}</div><script type="module" src="/@vite/client"></script><script type="module" src="/src/main.tsx"></script></body></html>`;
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
  await ensureFile(resolve(clientAssetsDirectory, "index.html"), "web client index.html");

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
    clientRootDirectory: clientAssetsDirectory,
    renderer: {
      async render(url, websiteData) {
        const markup = await loaded.render(url, websiteData);
        return createDocument(markup, websiteData, assets);
      },
    },
  };
}

async function createDevelopmentRuntime(): Promise<SsrRuntime> {
  const { createServer, loadConfigFromFile } = await import("vite");
  const configPath = resolve(webDirectory, "vite.config.ts");
  const loaded = await loadConfigFromFile({ command: "serve", mode: "development" }, configPath);
  if (!loaded) throw new Error(`The Vite configuration at ${configPath} could not be loaded.`);
  const vite = await createServer({
    ...loaded.config,
    configFile: false,
    root: webDirectory,
    // The public-route proxy is for the standalone web dev server. Inside the
    // Express SSR process those paths must fall through to Express handlers.
    server: { ...loaded.config.server, middlewareMode: true, proxy: undefined },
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
