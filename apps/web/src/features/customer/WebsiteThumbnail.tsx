import type { ReactNode } from "react";
import type { CustomerDashboard } from "@habesha/contracts";
import { templateScreenshot } from "@/features/marketing/home/homeAssets";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { templateCardImage } from "@/templates/templateCardImages";

type CustomerWebsite = CustomerDashboard["websites"][number];

/** The design the website uses: its catalog template, or the café design of an older website. */
export function websiteTemplateId(website: Pick<CustomerWebsite, "catalogTemplateId" | "templateId">): string | undefined {
  return website.catalogTemplateId ?? website.templateId ?? undefined;
}

export function websiteTemplateName(website: Pick<CustomerWebsite, "catalogTemplateId" | "templateId">): string | undefined {
  const id = websiteTemplateId(website);
  return id ? builtInTemplateCatalog.find((template) => template.id === id)?.displayName : undefined;
}

type ThumbnailSource = { kind: "image"; src: string; width: number; height: number } | { kind: "template"; name: string };

/**
 * Picks the best available picture of a website's design: a full-page screenshot of its template, then the
 * template's card image, then a lettered tile for the template (never a generic icon).
 */
export function websiteThumbnailSource(website: Pick<CustomerWebsite, "catalogTemplateId" | "templateId">): ThumbnailSource {
  // A generated design keeps the built-in café design it was derived from, so try that one second.
  const ids = [website.catalogTemplateId, website.templateId].filter((id): id is NonNullable<typeof id> => Boolean(id));
  for (const id of ids) {
    const screenshot = templateScreenshot(id, "desktop");
    if (screenshot) return { kind: "image", src: screenshot.src, width: screenshot.width, height: screenshot.height };
    const template = builtInTemplateCatalog.find((item) => item.id === id);
    const card = template ? templateCardImage(template) : undefined;
    if (card) return { kind: "image", src: card.src, width: 800, height: 500 };
  }
  return { kind: "template", name: websiteTemplateName(website) ?? "Custom design" };
}

/**
 * A 16:9 picture of the website's design, cropped from the top so the header and hero stay in view.
 * The parent decides the width; the height follows the fixed aspect ratio on every screen size.
 */
export function WebsiteThumbnail({ website, className = "", children }: { website: CustomerWebsite; className?: string; children?: ReactNode }) {
  const source = websiteThumbnailSource(website);
  const name = website.businessName?.trim() || website.slug;
  const templateName = websiteTemplateName(website);
  return <div className={`relative aspect-[16/9] w-full overflow-hidden bg-muted ${className}`}>
    {source.kind === "image"
      ? <img alt={`${name} uses the ${templateName ?? "selected"} design`} className="absolute inset-0 h-full w-full object-cover object-top" decoding="async" height={source.height} loading="lazy" src={source.src} width={source.width}/>
      : <div aria-label={`${name} uses the ${source.name} design`} className="absolute inset-0 flex flex-col justify-between bg-[linear-gradient(135deg,var(--brass-soft),var(--muted))] p-4" role="img">
        <span aria-hidden="true" className="h-1.5 w-16 rounded-full bg-foreground/15"/>
        <span aria-hidden="true" className="max-w-[80%] text-lg font-semibold leading-tight tracking-[-0.01em] text-foreground/80">{name}</span>
        <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">{source.name}</span>
      </div>}
    {children}
  </div>;
}
