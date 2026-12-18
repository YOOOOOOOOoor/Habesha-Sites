import type { CatalogTemplate } from "@habesha/contracts";

/**
 * Static card images for the four built-in Café & Bakery templates, captured from each template's real
 * rendered hero (see public/assets/template-cards/README.md). Only the template cards use this mapping;
 * a template without an entry keeps its live render, and the Preview page always stays live.
 */
const cafeCardImages: Readonly<Record<string, { src: string; alt: string }>> = {
  "modern-editorial": { src: "/assets/template-cards/signature.webp", alt: "Signature template preview" },
  "butter-crumb": { src: "/assets/template-cards/butter-crumb.webp", alt: "Butter & Crumb template preview" },
  "cafe-heritage": { src: "/assets/template-cards/heritage.webp", alt: "Heritage template preview" },
  "cafe-urban": { src: "/assets/template-cards/urban.webp", alt: "Urban template preview" },
};

export const TEMPLATE_CARD_IMAGE_WIDTH = 800;
export const TEMPLATE_CARD_IMAGE_HEIGHT = 500;

export function templateCardImage(template: Pick<CatalogTemplate, "id" | "category">): { src: string; alt: string } | undefined {
  return template.category === "cafe-bakery" ? cafeCardImages[template.id] : undefined;
}

/** Fills its positioned parent, cropped from the top so the header and headline always stay in view. */
export function TemplateCardImage({ image, className = "" }: { image: { src: string; alt: string }; className?: string }) {
  return <img alt={image.alt} className={`absolute inset-0 h-full w-full object-cover object-top ${className}`} decoding="async" height={TEMPLATE_CARD_IMAGE_HEIGHT} loading="lazy" src={image.src} width={TEMPLATE_CARD_IMAGE_WIDTH}/>;
}
