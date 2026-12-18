/**
 * Static images bundled for the public homepage (apps/web/public/assets/marketing).
 * Photos: WebP variants resized from the template photography (attribution.json beside them).
 * Template screenshots: full-page captures of the live template previews, 640px wide (a 1280px page at half size) for
 * desktop or 390px wide for mobile. Refresh them with apps/web/scripts/capture-template-screenshots.mjs after a redesign.
 */

type Size = { width: number; height: number };
export type TemplateScreenshot = Size & { src: string };

const shot = (file: string, width: number, height: number): TemplateScreenshot => ({ src: `/assets/marketing/templates/${file}.jpg`, width, height });
const desktop = (file: string) => shot(file, 640, 1200);
const mobile = (file: string) => shot(file, 390, 1800);

/** Templates that have full-page screenshots (captured 2026-12-17). Others show their live preview in cards and cannot fill a hero frame. */
const TEMPLATE_SCREENSHOTS: Readonly<Record<string, { desktop: TemplateScreenshot; mobile?: TemplateScreenshot }>> = {
  "cafe-heritage": { desktop: desktop("cafe-heritage"), mobile: mobile("cafe-heritage-mobile") },
  "restaurant-heritage": { desktop: desktop("restaurant-heritage"), mobile: mobile("restaurant-heritage-mobile") },
  "butter-crumb": { desktop: desktop("butter-crumb"), mobile: mobile("butter-crumb-mobile") },
  "restaurant-modern": { desktop: desktop("restaurant-modern"), mobile: mobile("restaurant-modern-mobile") },
  "cafe-urban": { desktop: desktop("cafe-urban"), mobile: mobile("cafe-urban-mobile") },
  "personal-portfolio": { desktop: desktop("personal-portfolio"), mobile: mobile("personal-portfolio-mobile") },
  "personal-brand": { desktop: desktop("personal-brand"), mobile: mobile("personal-brand-mobile") },
  "ecommerce-brutalist": { desktop: desktop("ecommerce-brutalist"), mobile: mobile("ecommerce-brutalist-mobile") },
};

export function templateScreenshot(templateId: string, kind: "desktop" | "mobile"): TemplateScreenshot | undefined {
  return TEMPLATE_SCREENSHOTS[templateId]?.[kind];
}
export function templatesWithScreenshot(kind: "desktop" | "mobile"): string[] {
  return Object.keys(TEMPLATE_SCREENSHOTS).filter((id) => templateScreenshot(id, kind));
}

/** Sizes of every bundled photo variant, keyed by name; `src` values look like /assets/marketing/photos/<name>-<width>.webp. */
const PHOTO_VARIANTS: Readonly<Record<string, Readonly<Record<number, number>>>> = {
  // name: { width: height }
  "hero-bakery": { 960: 1440, 1600: 2400 },
  "baker-workspace": { 480: 720 },
  "bakery-counter": { 480: 360 },
  "pastry-shelves": { 480: 360, 960: 720 },
  "artisan-bread": { 480: 320, 960: 640 },
  "coffee-and-pastry": { 480: 320, 960: 640 },
  "ethiopian-coffee-ceremony": { 480: 693, 960: 1386 },
};
const PHOTO_SRC = /^\/assets\/marketing\/photos\/([a-z-]+)-(\d+)\.webp$/u;

export type ResponsiveImage = { src: string; srcSet?: string; width?: number; height?: number };
/** srcset and intrinsic size for a bundled photo; uploads and unknown files are returned as they are. */
export function responsiveImage(src: string): ResponsiveImage {
  const match = PHOTO_SRC.exec(src);
  const variants = match ? PHOTO_VARIANTS[match[1]!] : undefined;
  const width = match ? Number(match[2]) : NaN;
  if (!match || !variants || !(width in variants)) return { src };
  const widths = Object.keys(variants).map(Number).sort((a, b) => a - b);
  return {
    src,
    srcSet: widths.length > 1 ? widths.map((w) => `/assets/marketing/photos/${match[1]}-${w}.webp ${w}w`).join(", ") : undefined,
    width,
    height: variants[width],
  };
}
/** Every bundled photo variant, for the Home page editor's image picker. */
export function bundledHomepagePhotos(): { src: string; name: string; width: number; height: number }[] {
  return Object.entries(PHOTO_VARIANTS).flatMap(([name, variants]) => Object.entries(variants).map(([width, height]) => ({
    src: `/assets/marketing/photos/${name}-${width}.webp`, name: `${name}-${width}.webp`, width: Number(width), height,
  })));
}
export const marketingPhoto = (name: keyof typeof PHOTO_VARIANTS & string, width: number) => `/assets/marketing/photos/${name}-${width}.webp`;
