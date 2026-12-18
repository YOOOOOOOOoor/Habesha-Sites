import type { AnchorHTMLAttributes, CSSProperties, MouseEvent, ReactNode } from "react";
import type { SharedMenuModule } from "@habesha/contracts";
import { isStudioSectionHidden } from "../../studioSettings";
import { RestaurantImage, restaurantCopyText, restaurantImageAlt, type RestaurantRuntime } from "../restaurantShared";

/** Everything the Sable & Stone views need from the runtime, resolved once per render. */
export interface SableStoneKit {
  runtime: RestaurantRuntime;
  content: RestaurantRuntime["content"];
  path: string;
  menu: RestaurantRuntime["menu"];
  copy: NonNullable<RestaurantRuntime["content"]["modules"]["restaurant"]> | undefined;
  pages: { label: string; path: string }[];
  headerAction: { label: string; href: string };
  copyright: string;
  isPreview: boolean;
  text(key: string, fallback: string): string;
  href(to: string): string;
  image(source?: string | null, options?: { className?: string; alt?: string; priority?: boolean }): ReactNode;
}

export function createSableStoneKit(runtime: RestaurantRuntime): SableStoneKit {
  const { content } = runtime;
  const copy = content.modules.restaurant;
  return {
    runtime,
    content,
    path: runtime.path,
    menu: runtime.menu,
    copy,
    pages: content.navigation.filter((item) => item.href !== "/" && !(item.href === "/gallery" && isStudioSectionHidden(content, "gallery"))).map((item) => ({ label: item.label, path: item.href })),
    headerAction: copy?.headerAction ?? { label: "Plan a visit", href: "/contact" },
    copyright: (copy?.copyrightText ?? "© {year} {name}").replaceAll("{year}", String(new Date().getFullYear())).replaceAll("{name}", content.identity.name),
    isPreview: runtime.context.mode === "preview",
    text: (key, fallback) => restaurantCopyText(content, key, fallback),
    href: (to) => to.startsWith("/") ? `${runtime.basePath}${to === "/" ? "" : to}` : to,
    image: (source, options = {}) => <RestaurantImage runtime={runtime} source={source} className={options.className ?? ""} alt={options.alt || restaurantImageAlt(content, source ?? undefined)} priority={options.priority} />,
  };
}

type SiteLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { kit: SableStoneKit; to: string; onNavigate?: () => void };

/** Internal links navigate through the runtime; anything else (tel:, mailto:, https:) is a normal anchor. */
export function SiteLink({ kit, to, onNavigate, onClick, children, ...rest }: SiteLinkProps) {
  const internal = to.startsWith("/");
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!internal || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onNavigate?.();
    kit.runtime.go(to);
  };
  return <a href={kit.href(to)} onClick={handle} {...rest}>{children}</a>;
}

export type SharedMenuCategory = SharedMenuModule["categories"][number];
export type SharedMenuItem = SharedMenuCategory["items"][number];
export interface MenuEntry { category: SharedMenuCategory; item: SharedMenuItem }

export function allMenuEntries(kit: SableStoneKit): MenuEntry[] {
  return kit.menu?.categories.flatMap((category) => category.items.map((item) => ({ category, item }))) ?? [];
}

/**
 * One price format for the whole template: purely numeric prices keep the historic "$" output
 * ("18" → "$18"), anything else ("ETB 450", "from 12") is shown exactly as written, and an empty
 * price falls back to the supplied copy.
 */
export function formatMenuPrice(price: string | undefined | null, fallback: string): string {
  const value = price?.trim() ?? "";
  if (!value) return fallback;
  return /^\d+(?:[.,]\d{1,2})?$/u.test(value) ? `$${value}` : value;
}

function parseHexColor(value: string): [number, number, number] | undefined {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(value.trim());
  if (!match) return undefined;
  const hex = match[1]!.length === 3 ? [...match[1]!].map((character) => character + character).join("") : match[1]!;
  return [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16)) as [number, number, number];
}

function relativeLuminance([red, green, blue]: [number, number, number]): number {
  const channel = (value: number) => { const scaled = value / 255; return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

export function contrastRatio(foreground: string, background: string): number | undefined {
  const first = parseHexColor(foreground);
  const second = parseHexColor(background);
  if (!first || !second) return undefined;
  const [light, dark] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Picks whichever candidate (owner palette colours only) reads best on the given background. */
export function readableOn(background: string, candidates: string[]): string {
  let best = candidates[0]!;
  let bestRatio = -1;
  for (const candidate of candidates) {
    const ratio = contrastRatio(candidate, background) ?? -1;
    if (ratio > bestRatio) { best = candidate; bestRatio = ratio; }
  }
  return best;
}

/** CSS variables derived from the owner's palette: text colours that stay legible on primary and accent fields. */
export function sableStoneContrastStyle(content: RestaurantRuntime["content"]): CSSProperties {
  const palette = content.modules.restaurant?.appearance?.palette;
  if (!palette) return {};
  const textChoices = [palette.background, palette.surface, palette.text];
  return {
    "--ss-on-primary": readableOn(palette.primary, textChoices),
    "--ss-on-accent": readableOn(palette.accent, textChoices),
  } as CSSProperties;
}

const googleFontFamilies: Record<string, string> = {
  "Fraunces": "Fraunces:opsz,wght,SOFT@9..144,400..900,0..100",
  "DM Sans": "DM+Sans:wght@400;500;600;700",
  "Cormorant Garamond": "Cormorant+Garamond:wght@400;500;600;700",
  "Manrope": "Manrope:wght@400;500;600;700;800",
  "Caveat": "Caveat:wght@500;600;700",
};

/** One stylesheet per family so an unknown or misspelled owner font can never break the others. */
export function sableStoneFontStylesheets(content: RestaurantRuntime["content"]): string[] {
  const typography = content.modules.restaurant?.appearance?.typography;
  const families = [...new Set([typography?.headingFont ?? "Fraunces", typography?.bodyFont ?? "DM Sans", "Caveat"].map((font) => font.trim()).filter(Boolean))];
  return families.map((font) => `https://fonts.googleapis.com/css2?family=${googleFontFamilies[font] ?? encodeURIComponent(font).replaceAll("%20", "+")}&display=swap`);
}
