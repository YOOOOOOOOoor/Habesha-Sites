// Captures the full-page template screenshots the homepage hero and template cards use
// (apps/web/public/assets/marketing/templates), from the running dev server, through the Chrome DevTools Protocol.
// Needs `npm run dev:web` and `npm run dev:api` running and Google Chrome installed (set CHROME_PATH otherwise).
// Usage: node apps/web/scripts/capture-template-screenshots.mjs [outDir] [templateId...]
// Review the images before committing; add a template here and in features/marketing/home/homeAssets.ts together.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const outDir = process.argv[2] ?? resolve(dirname(fileURLToPath(import.meta.url)), "../public/assets/marketing/templates");
const only = process.argv.slice(3);
const TEMPLATES = [
  ["cafe-bakery", "cafe-urban"], ["cafe-bakery", "cafe-heritage"], ["cafe-bakery", "butter-crumb"],
  ["restaurant", "restaurant-heritage"], ["restaurant", "restaurant-modern"],
  ["personal", "personal-portfolio"], ["personal", "personal-brand"],
  ["e-commerce", "ecommerce-brutalist"],
].filter(([, id]) => !only.length || only.includes(id));
const KINDS = { desktop: { width: 1280, height: 800, mobile: false, clipH: 2400, scale: 0.5 }, mobile: { width: 390, height: 844, mobile: true, clipH: 1800, scale: 1 } };
const HIDE = ".template-preview-site-header,.template-preview-toolbar{display:none!important}";

mkdirSync(outDir, { recursive: true });
const profile = join(tmpdir(), "ethio-sites-template-capture");
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let version;
for (let i = 0; i < 50 && !version; i++) { try { version = await (await fetch("http://127.0.0.1:9333/json/version")).json(); } catch { await sleep(200); } }
const target = await (await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0; const pending = new Map(); const waiters = [];
ws.addEventListener("message", ({ data }) => {
  const msg = JSON.parse(data);
  if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); }
  else if (msg.method) for (const w of [...waiters]) if (w.method === msg.method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg.params); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const once = (method) => new Promise((resolve) => waiters.push({ method, resolve }));
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;

await send("Page.enable");
await send("Runtime.enable");
const report = [];
for (const [category, id] of TEMPLATES) {
  for (const [kind, v] of Object.entries(KINDS)) {
    await send("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: 1, mobile: v.mobile });
    await send("Emulation.setTouchEmulationEnabled", { enabled: v.mobile });
    const loaded = once("Page.loadEventFired");
    await send("Page.navigate", { url: `${BASE}/templates/${category}/${id}` });
    await loaded;
    await sleep(2500);
    await evaluate(`(async()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(HIDE)};document.head.append(s);await document.fonts.ready;const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n;(n=tw.nextNode());)if(n.nodeValue.includes("\u00e2\u20ac"))n.nodeValue=n.nodeValue.replaceAll("\u00e2\u20ac\u201c","\u2013").replaceAll("\u00e2\u20ac\u2122","\u2019").replaceAll("\u00e2\u20ac\u00a6","\u2026");
      for(let y=0;y<${v.clipH};y+=300){scrollTo(0,y);await new Promise(r=>setTimeout(r,120));}
      await Promise.all([...document.images].filter(i=>!i.complete).map(i=>new Promise(r=>{i.onload=i.onerror=r;setTimeout(r,4000);})));
      scrollTo(0,0);await new Promise(r=>setTimeout(r,1200));})()`);
    const info = await evaluate(`({h:document.documentElement.scrollHeight,title:document.title,overflowX:document.documentElement.scrollWidth>innerWidth,err:!!document.body.innerText.match(/not publicly available|Something went wrong|not found/i)})`);
    const clipH = Math.min(v.clipH, info.h);
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 82, captureBeyondViewport: true, clip: { x: 0, y: 0, width: v.width, height: clipH, scale: v.scale } });
    const file = `${id}${kind === "mobile" ? "-mobile" : ""}.jpg`;
    writeFileSync(join(outDir, file), Buffer.from(shot.data, "base64"));
    report.push({ file, pageHeight: info.h, captured: [v.width * v.scale, clipH * v.scale], overflowX: info.overflowX, errorText: info.err });
  }
}
console.log(JSON.stringify(report, null, 1));
ws.close();
chrome.kill();
