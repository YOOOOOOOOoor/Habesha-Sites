import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { prefersLiteMotion } from "./liteMotion";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const storyCss = async () => {
  const css = await read("../../../styles/marketingHome.css");
  const start = css.indexOf("/* ---------- How it works");
  return css.slice(start, css.indexOf("@keyframes lp-cap-in", start)).replace(/\/\*[\s\S]*?\*\//gu, "");
};

test("How it works animates only transform and opacity, so the compositor can run it on a slow phone", async () => {
  const css = await storyCss();
  assert.doesNotMatch(css, /@property --s[123]|var\(--s[123]\)|--fill/u, "no animated inherited variables (they restyle the whole section every frame)");
  assert.doesNotMatch(css, /clip-path/u, "no clip-path reveals (they repaint every frame)");
  for (const match of css.matchAll(/transition:([^;}]+)/gu)) {
    const properties = match[1]!.split(",").map((part) => part.trim().split(/\s+/u)[0]!);
    for (const property of properties) assert.ok(["transform", "opacity", "background-color", "color", "var(--t-move)", "var(--t-fade)"].includes(property) || property.startsWith("var("), `"${property}" is not animated in the story`);
  }
  assert.match(css, /\.lp-stage-cursor \{[^}]*transform: translate\(26%, 64%\)/u, "the cursor moves with translate, not left/top");
  assert.doesNotMatch(css, /\.lp-stage-cursor \{[^}]*filter:/u);
  assert.match(css, /\.lp-story\[data-animating\] :is\([^)]*\) \{ will-change: transform, opacity; \}/u, "will-change only while a step change plays");
});

test("weaker devices get lite motion: 4 or fewer cores, 4 GB or less, or Data Saver", () => {
  const nav = (values: Record<string, unknown>) => values as unknown as Navigator;
  assert.equal(prefersLiteMotion(nav({ hardwareConcurrency: 4, deviceMemory: 8 })), true);
  assert.equal(prefersLiteMotion(nav({ hardwareConcurrency: 8, deviceMemory: 4 })), true, "a Galaxy M13 (8 cores, 4 GB) is lite");
  assert.equal(prefersLiteMotion(nav({ hardwareConcurrency: 8, deviceMemory: 8, connection: { saveData: true } })), true);
  assert.equal(prefersLiteMotion(nav({ hardwareConcurrency: 8, deviceMemory: 8 })), false);
  assert.equal(prefersLiteMotion(nav({ hardwareConcurrency: 8 })), false, "unknown memory (Safari, Firefox) is not lite by itself");
});

test("lite mode crossfades the steps, and phones drop blur and heavy shadows", async () => {
  const css = await read("../../../styles/marketingHome.css");
  assert.match(css, /\.lp-home\[data-lite="on"\] \.lp-story :is\([^)]*\) \{\s*transform: none !important; transition: opacity \.25s ease-out !important;/u);
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.lp-site-head\.lp-scrolled \{ background: var\(--paper\); backdrop-filter: none; \}/u);
  const motion = await read("./useHomeMotion.ts");
  assert.match(motion, /const lite = prefersLiteMotion\(\);\s*if \(lite\) root\.dataset\.lite = "on";/u);
});

test("scroll work runs once per frame, and the stage's pictures are decoded before the section arrives", async () => {
  const steps = await read("./useStorySteps.ts");
  assert.match(steps, /const onScroll = \(\) => \{ if \(!scrollFrame\) scrollFrame = window\.requestAnimationFrame\(onScrollFrame\); \};/u);
  assert.match(steps, /window\.addEventListener\("scroll", onScroll, \{ passive: true \}\)/u);
  const story = await read("./HomeStory.tsx");
  assert.match(story, /image\.loading = "eager"; void image\.decode\?\.\(\)/u);
  assert.match(story, /<FrameShot frame=\{phone\} lazy \/>/u);
});
