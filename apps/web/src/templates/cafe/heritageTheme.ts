import type { CSSProperties } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { builtInCafeOriginalColors, isBuiltInCafeOriginalPalette } from "./builtInCafeContent";
import { cafeThemeFonts, ensureContrast, mix, pairOn, type SignatureThemeFallback } from "./signatureTheme";

export type HeritageThemeFallback = SignatureThemeFallback;

/**
 * Colour, type and mode tokens for Heritage below the hero, "The ceremony table".
 * The header and hero keep their live styles; these tokens only reach the new sections.
 * Original colours keep the live Heritage values (coffee #593419, saffron #D7A442, paper #F6EFDF,
 * ink #302016, and the #FFF8E9 menu card the live design already uses). Custom brand colours and
 * dark mode are derived from the same four saved colours; any text role that misses WCAG AA
 * (7:1 for body text, 4.5:1 for small text and buttons, 3:1 for focus rings) is moved until it
 * passes and recorded in `fallbacks`.
 */
export function heritageTheme(content: CafeWebsiteContentV3): { style: CSSProperties; fallbacks: HeritageThemeFallback[]; original: boolean; ceremonialType: boolean } {
  const fallbacks: HeritageThemeFallback[] = [];
  const presentation = content.presentation;
  const original = isBuiltInCafeOriginalPalette(content, "heritage");
  const live = builtInCafeOriginalColors["cafe-heritage"]!;
  const colors = original || !presentation.brandColors
    ? { primary: live.primary!, secondary: live.secondary!, background: live.background!, text: live.text! }
    : presentation.brandColors;
  const dark = presentation.mode === "dark";

  let bg: string; let card: string; let ink: string; let band: string; let clay: string; let accent: string; let gold: string;
  if (!dark) {
    bg = colors.background;
    card = original ? "#FFF8E9" : mix(colors.background, "#FFFFFF", 0.55);
    ink = colors.text;
    band = colors.primary;
    clay = colors.primary;
    accent = original ? "#83562C" : mix(colors.secondary, colors.text, 0.4);
    gold = colors.secondary;
  } else {
    // The same dark ground the live header and hero use (builtInCafeStyle), so the hero curve meets the page without a seam.
    bg = mix("#101713", colors.background, 0.12);
    card = mix(bg, "#FFFFFF", 0.06);
    ink = mix(colors.background, "#FFFFFF", 0.3);
    band = mix(colors.primary, "#000000", 0.35);
    clay = mix(colors.primary, "#FFFFFF", 0.5);
    accent = mix(colors.secondary, "#FFFFFF", 0.2);
    gold = colors.secondary;
  }
  const gallery = mix(bg, colors.secondary, dark ? 0.12 : 0.3);
  ink = ensureContrast("text", ink, [bg, card, gallery], 7, fallbacks);
  const muted = ensureContrast("muted text", mix(ink, bg, 0.28), [bg, card, gallery], 4.5, fallbacks);
  const line = mix(ink, bg, 0.8);
  clay = ensureContrast("price text", clay, [bg, card], 4.5, fallbacks);
  accent = ensureContrast("kicker text", accent, [bg, card, gallery], 4.5, fallbacks);
  // The coffee band (featured arches, visit card) is the primary colour; it deepens until its light text reaches 7:1.
  const bandInk = dark ? ink : original ? "#FFF6E8" : mix(colors.background, "#FFFFFF", 0.4);
  band = ensureContrast("band", band, [bandInk], 7, fallbacks);
  const bandMuted = ensureContrast("band muted text", mix(bandInk, band, 0.22), [band], 4.5, fallbacks);
  const bandAccent = ensureContrast("band kicker", original && !dark ? "#E6C985" : mix(colors.secondary, "#FFFFFF", 0.3), [band], 4.5, fallbacks);
  const button = pairOn("button", colors.secondary, [mix(colors.text, "#000000", 0.2), "#FFFFFF"], 4.5, fallbacks);
  const solid = pairOn("dark button", dark ? clay : colors.primary, [dark ? bg : "#FFFFFF", ink], 4.5, fallbacks);
  const footer = dark ? mix(bg, "#000000", 0.4) : ensureContrast("footer", mix(colors.text, "#000000", 0.12), ["#FFFFFF"], 9, fallbacks);
  const footerInk = ensureContrast("footer text", mix(colors.background, "#FFFFFF", 0.3), [footer], 7, fallbacks);
  const footerAccent = ensureContrast("footer kicker", mix(colors.secondary, "#FFFFFF", 0.2), [footer], 4.5, fallbacks);
  const weaveBase = dark ? mix(bg, colors.secondary, 0.16) : mix(colors.background, colors.secondary, 0.18);
  const weaveInk = ensureContrast("fallback initial", clay, [card], 4.5, fallbacks);
  const today = mix(dark ? card : bg, colors.secondary, dark ? 0.22 : 0.26);
  const todayInk = ensureContrast("today row", ink, [today], 7, fallbacks);
  const focus = ensureContrast("focus ring", dark ? clay : colors.primary, [bg, card], 3, fallbacks);
  const focusBand = ensureContrast("focus ring on band", bandAccent, [band], 3, fallbacks);
  // Heritage's ceremonial type (Playfair headings with Cormorant italics) only with Original colours and the default font.
  const ceremonialType = original && presentation.font === "elegant-serif";
  const type = cafeThemeFonts[presentation.font] ?? cafeThemeFonts["elegant-serif"];

  const style = {
    "--hb-bg": bg, "--hb-card": card, "--hb-ink": ink, "--hb-muted": muted, "--hb-line": line, "--hb-gallery": gallery,
    "--hb-clay": clay, "--hb-accent": accent, "--hb-gold": gold,
    "--hb-band": band, "--hb-band-ink": bandInk, "--hb-band-muted": bandMuted, "--hb-band-accent": bandAccent,
    "--hb-btn": button.background, "--hb-on-btn": button.text, "--hb-solid": solid.background, "--hb-on-solid": solid.text,
    "--hb-footer": footer, "--hb-footer-ink": footerInk, "--hb-footer-accent": footerAccent,
    "--hb-weave": weaveBase, "--hb-weave-a": `${colors.secondary}40`, "--hb-weave-b": `${colors.primary}26`, "--hb-weave-ink": weaveInk,
    "--hb-today": today, "--hb-on-today": todayInk, "--hb-focus": focus, "--hb-focus-band": focusBand,
    "--hb-shadow": dark ? "#000000AA" : `${mix(colors.text, "#000000", 0.4)}80`,
    "--hb-backdrop": `${mix(colors.text, "#000000", dark ? 0.6 : 0.3)}B8`,
    "--hb-serif": ceremonialType ? '"Playfair Display", Georgia, serif' : type.heading,
    "--hb-italic": ceremonialType ? '"Cormorant Garamond", Georgia, serif' : type.heading,
    "--hb-sans": type.body, "--hb-heading-weight": String(type.weight),
  } as CSSProperties;
  return { style, fallbacks, original, ceremonialType };
}
