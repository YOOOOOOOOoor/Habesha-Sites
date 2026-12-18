import type { CSSProperties } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { builtInCafeOriginalColors, isBuiltInCafeOriginalPalette } from "./builtInCafeContent";
import { cafeThemeFonts, contrast, ensureContrast, mix, pairOn, type SignatureThemeFallback } from "./signatureTheme";

export type ButterCrumbThemeFallback = SignatureThemeFallback;

/**
 * Colour, type and mode tokens for Butter & Crumb, "The pâtisserie window".
 * Original colours keep the live Butter & Crumb values (terracotta #A95733, butter #EFC96E,
 * apricot #F0A044, cocoa #382317 on the #FFF9EF paper the live design already uses).
 * Custom brand colours and dark mode are derived from the same four saved colours; any text role
 * that misses WCAG AA (7:1 for body text, 4.5:1 for small text and buttons) is moved until it passes
 * and recorded in `fallbacks`.
 */
export function butterCrumbTheme(content: CafeWebsiteContentV3): { style: CSSProperties; fallbacks: ButterCrumbThemeFallback[]; original: boolean } {
  const fallbacks: ButterCrumbThemeFallback[] = [];
  const presentation = content.presentation;
  const original = isBuiltInCafeOriginalPalette(content, "bc");
  const live = builtInCafeOriginalColors["butter-crumb"]!;
  const colors = original || !presentation.brandColors
    ? { primary: live.primary!, secondary: live.secondary!, background: live.background!, text: live.text! }
    : presentation.brandColors;
  const dark = presentation.mode === "dark";

  let bg: string; let paper: string; let card: string; let ink: string; let terra: string; let gold: string; let ribbonBase: string;
  if (!dark) {
    // Original: the live design's paper (#FFF9EF) and peach band (#F3E2CF); the apricot becomes the ribbon.
    bg = original ? live.surface! : colors.background;
    paper = original ? "#F3E2CF" : mix(colors.background, colors.secondary, 0.16);
    card = original ? "#FFFDF8" : mix(colors.background, "#FFFFFF", 0.6);
    ink = colors.text;
    terra = colors.primary;
    gold = colors.secondary;
    ribbonBase = original ? colors.background : colors.secondary;
  } else {
    bg = mix(mix(colors.text, colors.primary, 0.3), "#0E0A08", 0.8);
    paper = mix(bg, "#FFFFFF", 0.035);
    card = mix(bg, "#FFFFFF", 0.07);
    ink = mix(colors.background, "#FFFFFF", 0.3);
    terra = mix(colors.primary, "#FFFFFF", 0.38);
    gold = mix(colors.secondary, "#FFFFFF", 0.15);
    ribbonBase = mix(colors.secondary, bg, 0.12);
  }
  ink = ensureContrast("text", ink, [bg, paper, card], 7, fallbacks);
  const muted = ensureContrast("muted text", mix(ink, bg, 0.3), [bg, paper, card], 4.5, fallbacks);
  const line = mix(ink, bg, dark ? 0.8 : 0.82);
  const terraInk = ensureContrast("accent text", dark ? terra : mix(terra, ink, 0.18), [bg, paper, card], 4.5, fallbacks);
  const terraSoft = mix(bg, colors.primary, dark ? 0.3 : 0.13);
  const chipText = ensureContrast("count chip", terraInk, [terraSoft], 4.5, fallbacks);
  const button = pairOn("button", dark ? terra : colors.primary, [dark ? bg : "#FFFDF8", ink], 4.5, fallbacks);
  const buttonHover = mix(button.background, contrast(button.text, "#000000") > contrast(button.text, "#FFFFFF") ? "#FFFFFF" : "#000000", 0.14);
  // The cocoa band (visit section) and the shop-window frame are deep versions of the text colour.
  // In light mode the band deepens until even white text can reach 7:1 on it (a light text colour would otherwise leave it too pale).
  const band = dark ? mix(bg, "#FFFFFF", 0.06) : ensureContrast("band", mix(colors.text, "#000000", 0.22), ["#FFFFFF"], 7.5, fallbacks);
  const bandInk = ensureContrast("band text", mix(colors.background, "#FFFFFF", 0.4), [band], 7, fallbacks);
  const bandMuted = ensureContrast("band muted text", mix(bandInk, band, 0.24), [band], 4.5, fallbacks);
  const bandAccent = ensureContrast("band accent", mix(colors.secondary, "#FFFFFF", 0.25), [band], 4.5, fallbacks);
  const frame = dark ? mix(bg, "#000000", 0.45) : mix(colors.text, "#000000", 0.12);
  const ribbon = pairOn("ribbon", ribbonBase, [dark ? bg : ink, dark ? ink : "#FFFDF8"], 4.5, fallbacks);
  // The hanging door sign stays light in both modes, like a printed card.
  const sign = original && !dark ? "#FFF9EF" : mix(colors.background, "#FFFFFF", 0.45);
  const signInk = ensureContrast("sign text", colors.text, [sign], 7, fallbacks);
  const signAccent = ensureContrast("sign status", colors.primary, [sign, mix(sign, colors.primary, 0.12)], 4.5, fallbacks);
  const today = pairOn("today row", colors.primary, ["#FFFDF8", signInk], 4.5, fallbacks);
  const focus = ensureContrast("focus ring", dark ? terra : ink, [bg, paper], 3, fallbacks);
  const focusBand = ensureContrast("focus ring on band", bandAccent, [band], 3, fallbacks);
  const awningLight = dark ? mix(colors.background, "#FFFFFF", 0.2) : mix(bg, "#FFFFFF", 0.55);
  const type = cafeThemeFonts[presentation.font] ?? cafeThemeFonts["elegant-serif"];

  const style = {
    colorScheme: dark ? "dark" : "light",
    "--bcw-bg": bg, "--bcw-paper": paper, "--bcw-card": card, "--bcw-ink": ink, "--bcw-muted": muted, "--bcw-line": line,
    "--bcw-terra": terra, "--bcw-terra-ink": terraInk, "--bcw-terra-soft": terraSoft, "--bcw-chip-ink": chipText, "--bcw-gold": gold,
    "--bcw-btn": button.background, "--bcw-on-btn": button.text, "--bcw-btn-hover": buttonHover,
    "--bcw-band": band, "--bcw-band-ink": bandInk, "--bcw-band-muted": bandMuted, "--bcw-band-accent": bandAccent,
    "--bcw-frame": frame, "--bcw-ribbon": ribbon.background, "--bcw-on-ribbon": ribbon.text,
    "--bcw-sign": sign, "--bcw-sign-ink": signInk, "--bcw-sign-accent": signAccent, "--bcw-today": today.background, "--bcw-on-today": today.text,
    "--bcw-focus": focus, "--bcw-focus-band": focusBand, "--bcw-awning": colors.primary, "--bcw-awning-light": awningLight,
    "--bcw-shadow": dark ? "#000000AA" : `${mix(colors.text, "#000000", 0.3)}66`,
    "--bcw-serif": type.heading, "--bcw-sans": type.body, "--bcw-heading-weight": String(type.weight), "--bcw-heading-scale": String(type.scale),
  } as CSSProperties;
  return { style, fallbacks, original };
}
