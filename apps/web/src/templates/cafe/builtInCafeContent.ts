import type { CSSProperties } from "react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";

export const builtInCafePaletteColors: Record<CafeWebsiteContentV3["presentation"]["palette"], { primary: string; secondary: string; background: string; text: string }> = {
  "forest-cream": { primary: "#234638", secondary: "#756044", background: "#FAF9F6", text: "#1C1B18" },
  "coffee-terracotta": { primary: "#4A2C1D", secondary: "#B8834A", background: "#F5F0E7", text: "#29211E" },
  "charcoal-gold": { primary: "#30363B", secondary: "#A88954", background: "#F1F0EB", text: "#202428" },
  "olive-sand": { primary: "#53583B", secondary: "#765739", background: "#F1EDDF", text: "#24251F" },
  "burgundy-ivory": { primary: "#683C43", secondary: "#9B6E62", background: "#F5EFEA", text: "#241A1B" },
  "ocean-stone": { primary: "#34545B", secondary: "#76503F", background: "#EDF0ED", text: "#1A2223" },
  "terracotta-linen": { primary: "#A65338", secondary: "#6F6340", background: "#F5EBDD", text: "#342B26" },
};

/** Original renderer colors recovered from the existing CSS token fallbacks and template defaults. */
export const builtInCafeOriginalColors: Record<string, Record<string, string>> = {
  "modern-editorial": { primary: "#254638", secondary: "#BD704E", background: "#F4F0E6", surface: "#FFFDF8", text: "#202C25", mutedText: "#6E7169", border: "#D9D2C2" },
  "cafe-urban": { primary: "#17331F", secondary: "#F6B52F", background: "#F1A51F", text: "#172719" },
  "cafe-heritage": { primary: "#593419", secondary: "#D7A442", background: "#F6EFDF", text: "#302016" },
  "butter-crumb": { primary: "#A95733", secondary: "#EFC96E", background: "#F0A044", surface: "#FFF9EF", text: "#382317" },
  "sunday-social": { primary: "#35271F", secondary: "#7D8260", background: "#F5F0E7", surface: "#FFFAF1", text: "#35271F" },
  "premium-coffee": { primary: "#644333", secondary: "#BD6845", background: "#F5EEE5", surface: "#FFFAF3", text: "#30251F" },
  "minimal-cafe": { primary: "#A65338", secondary: "#6F6340", background: "#F5EBDD", surface: "#FCF8F2", text: "#342B26" },
  "artisan-roastery": { primary: "#644333", secondary: "#BD6845", background: "#F5EEE5", surface: "#FFFAF3", text: "#30251F" },
  "contemporary-bistro": { primary: "#34545B", secondary: "#B36D51", background: "#EDF0ED", surface: "#FBFDFB", text: "#26343A" },
  "ethiopian-heritage": { primary: "#53583B", secondary: "#A06D44", background: "#F1EDDF", surface: "#FFFDF5", text: "#303228" },
};

const fontStacks: Record<CafeWebsiteContentV3["presentation"]["font"], { heading: string; body: string }> = {
  "contemporary-editorial": { heading: '"Fraunces", "Cormorant Garamond", Georgia, serif', body: '"DM Sans", Arial, sans-serif' },
  "elegant-serif": { heading: '"Playfair Display", "Bodoni 72", Georgia, serif', body: '"DM Sans", Arial, sans-serif' },
  "modern-sans": { heading: '"Plus Jakarta Sans", Manrope, Arial, sans-serif', body: '"Manrope", Arial, sans-serif' },
  "refined-hospitality": { heading: '"Cormorant Garamond", Georgia, serif', body: '"DM Sans", Arial, sans-serif' },
};

export function builtInCafeStyle(content: CafeWebsiteContentV3, prefix: "ss" | "bc" | "urban" | "heritage"): CSSProperties {
  const original = builtInCafeOriginalColors[content.presentation.design];
  const prefixOriginal = prefix === "urban" ? builtInCafeOriginalColors["cafe-urban"]
    : prefix === "heritage" ? builtInCafeOriginalColors["cafe-heritage"]
      : prefix === "bc" ? builtInCafeOriginalColors["butter-crumb"] : builtInCafeOriginalColors["sunday-social"];
  const preset = original ?? prefixOriginal ?? builtInCafePaletteColors[content.presentation.palette];
  const brandColors = content.presentation.brandColors;
  const colors = brandColors ? { ...preset, ...brandColors } : preset;
  const isOriginal = isBuiltInCafeOriginalPalette(content, prefix);
  const fonts = fontStacks[content.presentation.font];
  const dark = content.presentation.mode === "dark";
  const surface = dark ? `color-mix(in srgb, ${colors.background} 12%, #101713)` : colors.background;
  const text = dark ? `color-mix(in srgb, ${colors.text} 18%, white)` : colors.text;
  const card = dark ? `color-mix(in srgb, ${surface} 55%, #252a27)` : `color-mix(in srgb, ${colors.background} 92%, white)`;
  const soft = dark ? `color-mix(in srgb, ${surface} 72%, ${colors.secondary})` : `color-mix(in srgb, ${colors.background} 88%, ${colors.secondary})`;
  const accentSurface = dark ? `color-mix(in srgb, ${surface} 72%, ${colors.secondary})` : `color-mix(in srgb, ${colors.background} 76%, ${colors.secondary})`;
  const themeTokens: Record<string, string> = prefix === "urban" ? {
    "--urban-ground": surface, "--urban-ink": text, "--urban-accent": colors.primary,
    "--urban-pop": colors.secondary, "--urban-surface": soft, "--urban-card": card,
    "--urban-border": `color-mix(in srgb, ${text} 24%, transparent)`, "--urban-on-accent": surface,
  } : prefix === "heritage" ? {
    "--heritage-ground": surface, "--heritage-ink": text, "--heritage-clay": colors.primary,
    "--heritage-saffron": colors.secondary, "--heritage-surface": soft, "--heritage-card": card,
    "--heritage-border": `color-mix(in srgb, ${text} 22%, transparent)`,
  } : prefix === "bc" ? {
    "--bc-paper": surface, "--bc-ink": text, "--bc-primary": colors.primary,
    "--bc-butter": colors.secondary, "--bc-peach": accentSurface, "--bc-card": card,
    "--bc-muted": `color-mix(in srgb, ${text} 68%, ${surface})`,
    "--bc-border": `color-mix(in srgb, ${text} 22%, transparent)`,
    // The shared SS/BC stylesheet historically uses the SS token names for some shared rules.
    "--ss-paper": surface, "--ss-ink": text, "--ss-olive": colors.secondary,
    "--ss-primary": colors.primary, "--ss-soft": soft, "--ss-card": card,
  } : {
    "--ss-paper": surface, "--ss-ink": text, "--ss-primary": colors.primary,
    "--ss-olive": colors.secondary, "--ss-soft": soft, "--ss-card": card,
  };
  if (isOriginal && prefix === "bc") Object.assign(themeTokens, {
    "--bc-paper": "#FFF9EF", "--bc-ink": "#382317", "--bc-butter": "#EFC96E", "--bc-peach": "#F3E2CF",
    "--bc-card": "#FFF9EF", "--bc-primary": "#A95733", "--ss-paper": "#FFF9EF", "--ss-ink": "#382317",
    "--ss-olive": "#EFC96E", "--ss-primary": "#A95733", "--ss-soft": "#F3E2CF", "--ss-card": "#FFF9EF",
  });
  if (isOriginal && prefix === "ss") Object.assign(themeTokens, {
    "--ss-paper": "#F5F0E7", "--ss-ink": "#35271F", "--ss-olive": "#7D8260", "--ss-primary": "#35271F",
    "--ss-soft": "#FFFAF1", "--ss-card": "#FFFAF1",
  });
  return {
    colorScheme: content.presentation.mode,
    "--cafe-paper": surface,
    "--cafe-ink": text,
    "--cafe-primary": colors.primary,
    "--cafe-secondary": colors.secondary,
    "--cafe-heading-font": fonts.heading,
    "--cafe-body-font": fonts.body,
    ...themeTokens,
    [`--${prefix}-paper`]: surface,
    [`--${prefix}-ink`]: text,
    [`--${prefix}-primary`]: colors.primary,
    [`--${prefix}-olive`]: colors.secondary,
    [`--${prefix}-butter`]: colors.secondary,
    [`--${prefix}-soft`]: soft,
    [`--${prefix}-peach`]: accentSurface,
    [`--${prefix}-card`]: card,
    ...(isOriginal && prefix === "bc" ? { "--bc-paper": "#FFF9EF", "--bc-ink": "#382317", "--bc-butter": "#EFC96E", "--bc-peach": "#F3E2CF", "--bc-card": "#FFF9EF", "--bc-primary": "#A95733", "--ss-paper": "#FFF9EF", "--ss-ink": "#382317", "--ss-olive": "#EFC96E", "--ss-primary": "#A95733", "--ss-soft": "#F3E2CF", "--ss-card": "#FFF9EF" } : {}),
    ...(isOriginal && prefix === "ss" ? { "--ss-paper": "#F5F0E7", "--ss-ink": "#35271F", "--ss-olive": "#7D8260", "--ss-primary": "#35271F", "--ss-soft": "#FFFAF1", "--ss-card": "#FFFAF1" } : {}),
  } as CSSProperties;
}

export function isBuiltInCafeOriginalPalette(content: CafeWebsiteContentV3, prefix: "ss" | "bc" | "urban" | "heritage"): boolean {
  return isCafeOriginalColorPalette(content, prefix);
}

export function isCafeOriginalColorPalette(content: CafeWebsiteContentV3, fallback?: "ss" | "bc" | "urban" | "heritage"): boolean {
  const original = builtInCafeOriginalColors[content.presentation.design] ?? (fallback === "urban" ? builtInCafeOriginalColors["cafe-urban"]
    : fallback === "heritage" ? builtInCafeOriginalColors["cafe-heritage"]
      : fallback === "bc" ? builtInCafeOriginalColors["butter-crumb"] : fallback === "ss" ? builtInCafeOriginalColors["sunday-social"] : undefined);
  if (!original) return false;
  const current = content.presentation.brandColors;
  return !current || ["primary", "secondary", "background", "text"].every((key) => current[key as keyof typeof current]?.toUpperCase() === original[key]?.toUpperCase());
}

export function currentCafePage(content: CafeWebsiteContentV3, routePath: string) {
  const base = `/site/${encodeURIComponent(content.slug)}`;
  const pathname = new URL(routePath, "https://preview.invalid").pathname;
  const relativePath = pathname.startsWith(base) ? pathname.slice(base.length).replace(/^\/+|\/+$/gu, "") : "";
  const page = content.pages.find((entry) => entry.slug === relativePath);
  if (page?.publiclyAccessible) return page;
  return content.pages.find((entry) => entry.id === "home") ?? content.pages[0]!;
}

export function cafeNavigation(content: CafeWebsiteContentV3) {
  const pages = new Map(content.pages.map((page) => [page.id, page]));
  const items = content.navigation
    .filter((entry) => entry.visible)
    .slice()
    .sort((a, b) => a.order - b.order)
    .flatMap((entry) => {
      const page = pages.get(entry.pageId);
      if (!page?.publiclyAccessible || !page.visibleInNavigation) return [];
      if (entry.destinationType === "section") {
        const pageSection = page.sections.find((section) => section.id === entry.sectionId);
        const homeSection = page.id === "home" ? content.presentation.sections.find((section) => section.id === entry.sectionId) : undefined;
        if ((pageSection && !pageSection.visible) || (homeSection && !homeSection.visible) || (!pageSection && !homeSection)) return [];
      }
      const base = `/site/${encodeURIComponent(content.slug)}${page.slug ? `/${page.slug}` : ""}`;
      const href = entry.destinationType === "section" ? `${base}#${entry.sectionId}` : base;
      return [{ ...entry, href }];
    });
  if (content.productCatalog.showInNavigation && content.productCatalog.products.some((product) => product.publicationStatus === "published")) {
    items.push({ id: "product-catalog", label: content.productCatalog.title, href: `/site/${encodeURIComponent(content.slug)}/products`, destinationType: "page", pageId: "home", visible: true, order: Number.MAX_SAFE_INTEGER });
  }
  return items;
}

export function pageSectionCopy(content: CafeWebsiteContentV3, pageId: string, sectionId: string) {
  return content.pages.find((page) => page.id === pageId)?.sections.find((section) => section.id === sectionId);
}

export function visibleCafeSections(content: CafeWebsiteContentV3) {
  return content.presentation.sections.filter((section) => section.visible);
}

export function actionHref(value: string | undefined, fallback: string) {
  return value || fallback;
}

export function addressText(content: CafeWebsiteContentV3) {
  const address = content.contact?.address;
  return [address?.street, address?.locality, address?.region, address?.country].filter(Boolean).join(", ");
}

export function openingHoursText(content: CafeWebsiteContentV3) {
  return (content.contact?.openingHours ?? []).map((hours) => ({
    day: hours.day,
    value: hours.closed ? "Closed" : `${hours.opensAt}–${hours.closesAt}`,
  }));
}

export function publishedProductGroups(content: CafeWebsiteContentV3) {
  const products = content.productCatalog.products.filter((product) => product.publicationStatus === "published");
  const groups = content.productCatalog.categories.slice().sort((a, b) => a.order - b.order).map((category) => ({
    id: category.slug,
    name: category.name,
    products: products.filter((product) => product.categoryId === category.id),
  })).filter((group) => group.products.length > 0);
  const uncategorized = products.filter((product) => !product.categoryId);
  if (uncategorized.length) groups.push({ id: "other-products", name: content.productCatalog.title, products: uncategorized });
  return groups;
}

export function productInquiryHref(content: CafeWebsiteContentV3, productName: string) {
  const number = content.productCatalog.whatsappNumber?.replace(/\D/gu, "");
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(`Hello, I'm interested in ${productName}.`)}` : undefined;
}

export function socialLinks(content: CafeWebsiteContentV3) {
  const links = content.contact?.socialLinks ?? [];
  const handles = content.contact?.socialHandles;
  const handleLinks = [
    ["Instagram", handles?.instagram],
    ["Facebook", handles?.facebook],
    ["WhatsApp", handles?.whatsapp],
  ].flatMap(([label, value]) => value ? [{ label: String(label), value: String(value) }] : []);
  return { links, handles: handleLinks };
}
