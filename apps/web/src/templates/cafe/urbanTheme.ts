import type { CSSProperties } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { builtInCafeOriginalColors, isBuiltInCafeOriginalPalette } from "./builtInCafeContent";
import { cafeThemeFonts, ensureContrast, mix, pairOn, type SignatureThemeFallback } from "./signatureTheme";

export type UrbanThemeFallback = SignatureThemeFallback;

/**
 * Colour, type and mode tokens for Urban below the hero, "Street poster".
 * The header and hero keep their live styles; these tokens only reach the new ux- sections.
 * Original colours keep the live Urban values (orange ground #F1A51F, bottle green #17331F,
 * yellow pop #F6B52F, ink #172719) plus the #FFF4DC poster paper of the approved prototype.
 * Custom brand colours and dark mode are derived from the same four saved colours; any text role
 * that misses WCAG AA (7:1 for body text, 4.5:1 for small text and buttons, 3:1 for focus rings)
 * is moved until it passes and recorded in `fallbacks`.
 */
export function urbanTheme(content: CafeWebsiteContentV3): { style: CSSProperties; fallbacks: UrbanThemeFallback[]; original: boolean; posterType: boolean } {
  const fallbacks: UrbanThemeFallback[] = [];
  const presentation = content.presentation;
  const original = isBuiltInCafeOriginalPalette(content, "urban");
  const live = builtInCafeOriginalColors["cafe-urban"]!;
  const colors = original || !presentation.brandColors
    ? { primary: live.primary!, secondary: live.secondary!, background: live.background!, text: live.text! }
    : presentation.brandColors;
  const dark = presentation.mode === "dark";

  let ground: string; let paper: string; let ink: string; let band: string; let bandInk: string; let pop: string;
  if (!dark) {
    ground = colors.background;
    paper = original ? "#FFF4DC" : mix(colors.background, "#FFFFFF", 0.78);
    ink = colors.text;
    band = colors.primary;
    bandInk = original ? "#FFF4DC" : mix(colors.background, "#FFFFFF", 0.82);
    pop = colors.secondary;
  } else {
    // The same dark ground the live header and hero use (builtInCafeStyle), so the poster meets the page without a seam.
    ground = mix("#101713", colors.background, 0.12);
    paper = mix(ground, "#FFFFFF", 0.07);
    ink = mix(colors.background, "#FFFFFF", 0.82);
    band = mix(colors.primary, "#000000", 0.45);
    bandInk = ink;
    pop = colors.secondary;
  }
  ink = ensureContrast("text", ink, [ground, paper], 7, fallbacks);
  // Muted text only sits on the poster paper (cards, story, visit), never on the ground colour.
  const muted = ensureContrast("muted text", mix(ink, paper, 0.25), [paper], 4.5, fallbacks);
  // Kickers, numbers and prices on the paper and the ground use the primary colour (light) or the pop colour (dark).
  const accent = ensureContrast("accent text", dark ? mix(colors.secondary, "#FFFFFF", 0.1) : colors.primary, [ground, paper], 4.5, fallbacks);
  // The green board (menu, timetable): light text, and the pop colour for headings and prices.
  band = ensureContrast("board", band, [bandInk], 7, fallbacks);
  const bandMuted = ensureContrast("board muted text", mix(bandInk, band, 0.2), [band], 4.5, fallbacks);
  const bandPop = ensureContrast("board pop text", pop, [band], 4.5, fallbacks);
  // The pop panel (story title block, photo pop-up) is the secondary colour with dark text on it.
  const popPanel = pairOn("pop panel", pop, [colors.text, "#111111"], 7, fallbacks);
  const popAccent = ensureContrast("pop panel accent", dark ? mix(colors.primary, "#000000", 0.3) : colors.primary, [popPanel.background], 4.5, fallbacks);
  const button = pairOn("button", dark ? pop : colors.primary, [dark ? "#111111" : bandInk, ink], 4.5, fallbacks);
  const ghost = pairOn("ghost button", pop, [colors.text, "#111111"], 4.5, fallbacks);
  const footer = dark ? mix(ground, "#000000", 0.45) : ensureContrast("footer", colors.text, ["#FFFFFF"], 9, fallbacks);
  const footerInk = ensureContrast("footer text", dark ? ink : mix(colors.background, "#FFFFFF", 0.85), [footer], 7, fallbacks);
  const footerPop = ensureContrast("footer pop", pop, [footer], 4.5, fallbacks);
  const today = pop;
  const todayInk = pairOn("today row", today, [colors.text, "#111111"], 7, fallbacks).text;
  const focus = ensureContrast("focus ring", ink, [ground, paper], 3, fallbacks);
  const focusBand = ensureContrast("focus ring on board", pop, [band], 3, fallbacks);
  const focusPop = ensureContrast("focus ring on pop", colors.text, [popPanel.background], 3, fallbacks);
  // Thick poster borders and hard shadows: ink on light pages; a softer line and black shadows on dark pages.
  const rule = dark ? mix(ink, ground, 0.45) : ink;
  const shadow = dark ? "#000000" : ink;
  // Urban's poster type (heavy uppercase Plus Jakarta Sans) only with Original colours and the default font;
  // other font presets keep their own heading face, in normal case.
  const posterType = original && presentation.font === "contemporary-editorial";
  const type = cafeThemeFonts[presentation.font] ?? cafeThemeFonts["contemporary-editorial"];
  const uppercase = posterType || presentation.font === "modern-sans";

  const style = {
    "--ux-ground": ground, "--ux-paper": paper, "--ux-ink": ink, "--ux-muted": muted, "--ux-accent": accent,
    "--ux-band": band, "--ux-band-ink": bandInk, "--ux-band-muted": bandMuted, "--ux-band-pop": bandPop,
    "--ux-pop": popPanel.background, "--ux-on-pop": popPanel.text, "--ux-pop-accent": popAccent,
    "--ux-btn": button.background, "--ux-on-btn": button.text, "--ux-ghost": ghost.background, "--ux-on-ghost": ghost.text,
    "--ux-footer": footer, "--ux-footer-ink": footerInk, "--ux-footer-pop": footerPop,
    "--ux-today": today, "--ux-on-today": todayInk,
    "--ux-focus": focus, "--ux-focus-band": focusBand, "--ux-focus-pop": focusPop,
    "--ux-rule": rule, "--ux-shadow": shadow,
    "--ux-dots": `${colors.primary}33`, "--ux-backdrop": `${mix(colors.primary, "#000000", 0.6)}E6`,
    "--ux-display": posterType ? '"Plus Jakarta Sans", Manrope, Arial, sans-serif' : type.heading,
    "--ux-display-weight": posterType ? "800" : String(Math.max(type.weight, 600)),
    "--ux-case": uppercase ? "uppercase" : "none",
    "--ux-tracking": uppercase ? "-0.045em" : "-0.03em",
    "--ux-body": type.body,
  } as CSSProperties;
  return { style, fallbacks, original, posterType };
}
