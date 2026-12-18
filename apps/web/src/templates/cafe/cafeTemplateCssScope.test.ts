import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** Each redesigned café stylesheet, the root class every one of its selectors must start with, and its keyframe prefix. */
const scopedStylesheets: ReadonlyArray<{ file: string; root: string; keyframes: string }> = [
  { file: "signatureCafe.css", root: ".sg-site", keyframes: "sg-" },
  { file: "signatureCafeMenu.css", root: ".sg-site", keyframes: "sg-" },
  { file: "butterCrumbWindow.css", root: ".bcw-site", keyframes: "bcw-" },
  { file: "heritageBelowHero.css", root: ".heritage-site", keyframes: "heritage-hb-" },
  { file: "urbanBelowHero.css", root: ".urban-site", keyframes: "urban-ux-" },
];

function selectors(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  const found: string[] = [];
  // Every rule prelude: text before "{" that is not an at-rule. Keyframe steps are excluded.
  for (const match of withoutComments.matchAll(/(^|[{}])\s*([^{}@]+?)\s*\{/gu)) {
    const prelude = match[2]!.trim();
    if (!prelude || /^(from|to|\d+%)(\s*,\s*(from|to|\d+%))*$/u.test(prelude)) continue;
    found.push(...prelude.split(",").map((selector) => selector.trim()).filter(Boolean));
  }
  return found;
}

test("redesigned café stylesheets only style their own template root", () => {
  for (const { file, root, keyframes } of scopedStylesheets) {
    const css = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    const all = selectors(css);
    assert.ok(all.length > 20, `${file} should contain rules`);
    const leaking = all.filter((selector) => !(selector === root || selector.startsWith(`${root} `) || selector.startsWith(`${root}.`) || selector.startsWith(`${root}[`) || selector.startsWith(`${root}:`)));
    assert.deepEqual(leaking, [], `${file} has selectors outside ${root}`);
    assert.doesNotMatch(css, new RegExp(`@keyframes\\s+(?!${keyframes})`, "u"), `${file} keyframes must be prefixed with ${keyframes}`);
  }
});

test("the scoped root class is rendered only by its own template", () => {
  // The Signature home, menu and item pages share one root, rendered by SignatureLayout.
  const signature = readFileSync(new URL("./SignatureCafeChrome.tsx", import.meta.url), "utf8");
  assert.match(signature, /className=\{`sg-site /u);
  for (const other of ["ReferenceCafeWebsiteRenderer.tsx", "CafeWebsiteTemplate.tsx", "ButterCrumbRenderer.tsx", "UrbanCafeRenderer.tsx", "HeritageCafeRenderer.tsx", "BuiltInCafeChrome.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${other}`, import.meta.url), "utf8"), /\bsg-site\b/u, `${other} must not render .sg-site`);
  }
});

test("the Butter & Crumb root class is rendered only by Butter & Crumb", () => {
  const chrome = readFileSync(new URL("./ButterCrumbChrome.tsx", import.meta.url), "utf8");
  assert.match(chrome, /className=\{`bcw-site /u);
  for (const other of ["ReferenceCafeWebsiteRenderer.tsx", "CafeWebsiteTemplate.tsx", "SignatureCafeHome.tsx", "UrbanCafeRenderer.tsx", "HeritageCafeRenderer.tsx", "SundaySocialRenderer.tsx", "BuiltInCafeChrome.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${other}`, import.meta.url), "utf8"), /\bbcw-/u, `${other} must not render .bcw- classes`);
  }
});

test("Heritage below-hero styles only reach the new hb- classes, never the live header and hero", () => {
  const css = readFileSync(new URL("./heritageBelowHero.css", import.meta.url), "utf8");
  // .heritage-site is shared with the live stylesheets, so every new selector must also name an hb- class.
  const untargeted = selectors(css).filter((selector) => !/\.hb-[a-z]/u.test(selector));
  assert.deepEqual(untargeted, [], "heritageBelowHero.css selectors must target hb- classes");
  for (const live of ["heritageCafe.css", "heritageCafeRedesign.css"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${live}`, import.meta.url), "utf8"), /\.hb-/u, `${live} must not style the new hb- classes`);
  }
  for (const other of ["ReferenceCafeWebsiteRenderer.tsx", "CafeWebsiteTemplate.tsx", "SignatureCafeHome.tsx", "ButterCrumbRenderer.tsx", "ButterCrumbChrome.tsx", "UrbanCafeRenderer.tsx", "SundaySocialRenderer.tsx", "BuiltInCafeChrome.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${other}`, import.meta.url), "utf8"), /\bhb-/u, `${other} must not render .hb- classes`);
  }
});

test("Urban below-hero styles only reach the new ux- classes, never the live header and hero", () => {
  const css = readFileSync(new URL("./urbanBelowHero.css", import.meta.url), "utf8");
  // .urban-site is shared with the live stylesheets, so every new selector must also name a ux- class.
  const untargeted = selectors(css).filter((selector) => !/\.ux-[a-z]/u.test(selector));
  assert.deepEqual(untargeted, [], "urbanBelowHero.css selectors must target ux- classes");
  for (const live of ["urbanCafe.css", "urbanCafeRedesign.css"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${live}`, import.meta.url), "utf8"), /\.ux-/u, `${live} must not style the new ux- classes`);
  }
  for (const other of ["ReferenceCafeWebsiteRenderer.tsx", "CafeWebsiteTemplate.tsx", "SignatureCafeHome.tsx", "ButterCrumbRenderer.tsx", "ButterCrumbChrome.tsx", "HeritageCafeRenderer.tsx", "SundaySocialRenderer.tsx", "BuiltInCafeChrome.tsx"]) {
    assert.doesNotMatch(readFileSync(new URL(`./${other}`, import.meta.url), "utf8"), /\bux-/u, `${other} must not render .ux- classes`);
  }
});
