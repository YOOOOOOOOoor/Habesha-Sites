import type { ComponentType, ReactNode } from "react";
import { Link, useLocation } from "react-router";
import type { LucideProps } from "lucide-react";
import type { HomepageImage, TemplateCategory } from "@habesha/contracts";
import { TEMPLATES_SECTION_HASHES, TEMPLATES_SECTION_STATE } from "@/features/marketing/marketingNavigation";
import { responsiveImage } from "./homeAssets";

/** Lucide icon at the prototype's size and stroke; always decorative. */
export function Icon({ icon: Glyph, className = "" }: { icon: ComponentType<LucideProps>; className?: string }) {
  return <Glyph aria-hidden="true" className={`lp-i ${className}`.trim()} focusable="false" strokeWidth={1.8} />;
}

/** A heading whose ending words (`accent`) are the accent (blue in the hero, blue Georgia italic in How it works). An accent that is not the ending is ignored. */
export function Accented({ text, accent }: { text: string; accent: string }) {
  if (!accent || !text.endsWith(accent)) return <>{text}</>;
  return <>{text.slice(0, text.length - accent.length)}<span className="lp-serif">{accent}</span></>;
}

/** `#examples` is the pre-v2 id of the Templates section. */
const SECTION_ALIASES: Readonly<Record<string, string>> = { "#examples": "#templates", "#home": "#top" };
export function sectionHref(destination: string, onHomepage: boolean) {
  const hash = SECTION_ALIASES[destination] ?? destination;
  return onHomepage ? hash : `/${hash}`;
}

/**
 * A link to the Templates section that never puts a hash in the address bar: a real link to "/" (so a new
 * tab or a visit without JavaScript lands on the homepage) whose router state makes the homepage scroll
 * there. On the homepage it replaces the current entry and keeps the query string, so the back button
 * is unaffected.
 */
export function TemplatesSectionLink({ className, children, onClick, current }: { className?: string; children: ReactNode; onClick?: () => void; current?: boolean }) {
  const { pathname, search } = useLocation();
  const onHomepage = pathname === "/";
  return <Link aria-current={current ? "location" : undefined} className={className} onClick={onClick} preventScrollReset replace={onHomepage} state={TEMPLATES_SECTION_STATE} to={{ pathname: "/", search: onHomepage ? search : "" }}>{children}</Link>;
}

/** A homepage destination: in-page sections are anchors (smooth scrolling is handled on the page), routes use the router. */
export function HomeLink({ destination, className, children, onHomepage = true, onClick }: { destination: string; className?: string; children: ReactNode; onHomepage?: boolean; onClick?: () => void }) {
  if (TEMPLATES_SECTION_HASHES.includes(destination)) return <TemplatesSectionLink className={className} onClick={onClick}>{children}</TemplatesSectionLink>;
  if (destination.startsWith("#")) return <a className={className} href={sectionHref(destination, onHomepage)} onClick={onClick}>{children}</a>;
  return <Link className={className} onClick={onClick} to={destination}>{children}</Link>;
}

/** A content image with srcset for bundled photos; decorative images get empty alt text. */
export function HomeImage({ image, sizes, className, eager = false }: { image: HomepageImage; sizes?: string; className?: string; eager?: boolean }) {
  const responsive = responsiveImage(image.src);
  return <img
    alt={image.decorative ? "" : image.alt}
    className={className}
    decoding="async"
    height={responsive.height}
    loading={eager ? "eager" : "lazy"}
    sizes={responsive.srcSet ? sizes : undefined}
    src={responsive.src}
    srcSet={responsive.srcSet}
    width={responsive.width}
  />;
}

export const TEMPLATE_CATEGORY_LABELS: Readonly<Record<TemplateCategory, string>> = {
  "cafe-bakery": "Café & Bakery",
  restaurant: "Restaurant",
  personal: "Personal",
  "e-commerce": "E-commerce",
  "furniture-interior": "Furniture & Interior",
  "business-services": "Business & Services",
};
/** Filter chips follow the design's order; other categories follow when a featured template uses them. */
export const TEMPLATE_CATEGORY_ORDER: readonly TemplateCategory[] = ["cafe-bakery", "restaurant", "personal", "e-commerce", "furniture-interior", "business-services"];

/** "Sable & Stone" → "/site/sable-and-stone": the address a template's browser frame shows. */
export function siteAddressFor(name: string) {
  const slug = name.toLowerCase().replace(/&/gu, "and").normalize("NFKD").replace(/[̀-ͯ]/gu, "").replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");
  return `/site/${slug || "your-business"}`;
}
