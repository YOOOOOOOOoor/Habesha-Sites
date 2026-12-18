import type { CSSProperties } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { builtInCafeOriginalColors, isCafeOriginalColorPalette } from "./builtInCafeContent";

type Presentation = CafeWebsiteContentV3["presentation"];
type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)) as Rgb;
const rgbToHex = (rgb: Rgb) => `#${rgb.map((channel) => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
/** Mixes `amount` (0–1) of `target` into `color`. */
export const mix = (color: string, target: string, amount: number) => {
  const from = hexToRgb(color);
  const to = hexToRgb(target);
  return rgbToHex(from.map((channel, index) => channel + (to[index]! - channel) * amount) as Rgb);
};
export const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (first: string, second: string) => {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

export type SignatureThemeFallback = { role: string; from: string; to: string; against: string; ratio: number };

/** Moves `color` towards black or white, whichever separates it from every background faster, until it reaches `minimum`. */
export function ensureContrast(role: string, color: string, backgrounds: string[], minimum: number, fallbacks: SignatureThemeFallback[]) {
  const worst = (candidate: string) => Math.min(...backgrounds.map((background) => contrast(candidate, background)));
  if (worst(color) >= minimum) return color;
  const darkBackgrounds = backgrounds.every((background) => luminance(background) < 0.2);
  const target = darkBackgrounds ? "#FFFFFF" : "#000000";
  let candidate = color;
  for (let step = 1; step <= 20 && worst(candidate) < minimum; step += 1) candidate = mix(color, target, step * 0.05);
  fallbacks.push({ role, from: color, to: candidate, against: backgrounds.join(" / "), ratio: Number(worst(candidate).toFixed(2)) });
  return candidate;
}

/** Picks the better of two text colours on a background, then nudges the background if neither reaches `minimum`. */
export function pairOn(role: string, background: string, options: [string, string], minimum: number, fallbacks: SignatureThemeFallback[]) {
  const text = contrast(options[0], background) >= contrast(options[1], background) ? options[0] : options[1];
  if (contrast(text, background) >= minimum) return { background, text };
  const target = luminance(text) > 0.5 ? "#000000" : "#FFFFFF";
  let candidate = background;
  for (let step = 1; step <= 20 && contrast(text, candidate) < minimum; step += 1) candidate = mix(background, target, step * 0.05);
  fallbacks.push({ role, from: background, to: candidate, against: text, ratio: Number(contrast(text, candidate).toFixed(2)) });
  return { background: candidate, text };
}

export const cafeThemeFonts: Record<Presentation["font"], { heading: string; body: string; weight: number; scale: number }> = {
  "contemporary-editorial": { heading: '"Fraunces", "Cormorant Garamond", Georgia, serif', body: '"DM Sans", Arial, sans-serif', weight: 500, scale: 1 },
  "elegant-serif": { heading: '"Playfair Display", "Bodoni 72", Georgia, serif', body: '"DM Sans", Arial, sans-serif', weight: 500, scale: 0.97 },
  "modern-sans": { heading: '"Plus Jakarta Sans", Manrope, Arial, sans-serif', body: '"Manrope", Arial, sans-serif', weight: 650, scale: 0.94 },
  "refined-hospitality": { heading: '"Cormorant Garamond", Georgia, serif', body: '"DM Sans", Arial, sans-serif', weight: 500, scale: 1.1 },
};

/**
 * Colour, type and mode tokens for the Signature home page. Original colours reproduce the approved
 * design exactly; custom brand colours and dark mode are derived from the same four saved colours,
 * with any role that misses WCAG AA moved until it passes (and recorded in `fallbacks`).
 */
export function signatureTheme(content: CafeWebsiteContentV3): { style: CSSProperties; fallbacks: SignatureThemeFallback[]; original: boolean } {
  const fallbacks: SignatureThemeFallback[] = [];
  const presentation = content.presentation;
  const original = isCafeOriginalColorPalette(content);
  const base = builtInCafeOriginalColors["modern-editorial"]!;
  const colors = original || !presentation.brandColors
    ? { primary: base.primary!, secondary: base.secondary!, background: base.background!, text: base.text! }
    : presentation.brandColors;
  const dark = presentation.mode === "dark";

  let paper: string; let sheet: string; let ink: string; let primary: string; let accent: string;
  if (!dark) {
    paper = colors.background;
    sheet = original ? base.surface! : mix(colors.background, "#FFFFFF", 0.6);
    ink = colors.text;
    primary = colors.primary;
    accent = colors.secondary;
  } else {
    paper = mix(colors.background, "#101713", 0.88);
    sheet = mix(paper, "#FFFFFF", 0.05);
    ink = mix(colors.text, "#FFFFFF", 0.86);
    primary = mix(colors.primary, "#FFFFFF", 0.38);
    accent = mix(colors.secondary, "#FFFFFF", 0.3);
  }
  ink = ensureContrast("text", ink, [paper, sheet], 7, fallbacks);
  const muted = ensureContrast("muted text", original && !dark ? base.mutedText! : mix(ink, paper, 0.32), [paper, sheet], 4.5, fallbacks);
  const rule = original && !dark ? base.border! : mix(ink, paper, dark ? 0.78 : 0.8);
  const accentText = ensureContrast("accent text", accent, [paper, sheet], 4.5, fallbacks);
  const button = pairOn("button", primary, [dark ? paper : sheet, ink], 4.5, fallbacks);
  const tag = pairOn("kicker tag", accentText, [dark ? paper : sheet, ink], 4.5, fallbacks);
  // The footer keeps the brand colour; when neither light nor dark text reaches 7:1 on it, the footer is deepened instead.
  const { background: footer, text: footerText } = pairOn("footer", dark ? mix(colors.primary, "#0B110E", 0.72) : colors.primary, [dark ? ink : sheet, dark ? paper : ink], 7, fallbacks);
  const footerLabel = ensureContrast("footer label", original && !dark ? "#E3B590" : mix(accent, "#FFFFFF", 0.45), [footer], 4.5, fallbacks);
  const focus = ensureContrast("focus ring", accentText, [paper, sheet], 3, fallbacks);
  const type = cafeThemeFonts[presentation.font] ?? cafeThemeFonts["contemporary-editorial"];

  const style = {
    colorScheme: dark ? "dark" : "light",
    "--sg-paper": paper, "--sg-sheet": sheet, "--sg-ink": ink, "--sg-muted": muted, "--sg-rule": rule,
    "--sg-accent": accentText, "--sg-button": button.background, "--sg-on-button": button.text,
    "--sg-tag": tag.background, "--sg-on-tag": tag.text,
    "--sg-footer": footer, "--sg-on-footer": footerText, "--sg-footer-label": footerLabel, "--sg-focus": focus,
    "--sg-shadow": dark ? "#00000099" : `${ink}55`,
    "--sg-serif": type.heading, "--sg-sans": type.body, "--sg-heading-weight": String(type.weight), "--sg-heading-scale": String(type.scale),
  } as CSSProperties;
  return { style, fallbacks, original };
}
